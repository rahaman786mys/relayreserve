const { AnchorProvider, Wallet } = require('@anchor-lang/core');
const { PmAmmClient } = require('@pm-amm/sdk');
const { estimateSwapOutput, i80f48ToNumber, priceFromReserves } = require('@pm-amm/sdk/math');
const {
  TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction, getAssociatedTokenAddressSync, unpackAccount,
} = require('@solana/spl-token');
const {
  ComputeBudgetProgram, PublicKey, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY,
  SystemProgram, Transaction, TransactionInstruction,
} = require('@solana/web3.js');

const PM_AMM = new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y');
const MINT = new PublicKey('3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ');
const METADATA = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s');
const MICRO = 1_000_000;
const commitment = 'confirmed';
const pda = (program, label, ...seeds) => PublicKey.findProgramAddressSync([Buffer.from(label), ...seeds], program)[0];
const meta = (pubkey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
const ata = (owner, mint = MINT) => getAssociatedTokenAddressSync(mint, owner, true);

function integer(value, signed = false) {
  const bytes = Buffer.alloc(8);
  if (signed) bytes.writeBigInt64LE(BigInt(value));
  else bytes.writeBigUInt64LE(BigInt(value));
  return bytes;
}

function addresses(program, id) {
  const state = pda(program, 'relay', integer(id));
  const authority = pda(program, 'authority', state.toBuffer());
  const market = pda(PM_AMM, 'market', integer(id));
  const yes = pda(PM_AMM, 'yes_mint', market.toBuffer());
  const no = pda(PM_AMM, 'no_mint', market.toBuffer());
  const vault = pda(PM_AMM, 'vault', market.toBuffer());
  return { program, state, authority, market, yes, no, vault };
}

function instruction(a, opcode, keys, args = Buffer.alloc(0)) {
  return new TransactionInstruction({
    programId: a.program, keys: [meta(a.state, true), ...keys],
    data: Buffer.concat([Buffer.from([opcode]), args]),
  });
}

function openInstruction(a, terms) {
  const { sponsor, primary, reviewer, backup, tradeClose, primaryDeadline, recoveryDeadline, title, id } = terms;
  const name = Buffer.from(title, 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32LE(name.length);
  const args = Buffer.concat([
    integer(id), primary.toBuffer(), reviewer.toBuffer(), backup.toBuffer(),
    integer(tradeClose, true), integer(primaryDeadline, true), integer(recoveryDeadline, true), length, name,
  ]);
  const ix = instruction(a, 0, [
    meta(a.authority, true), meta(a.market, true), meta(MINT), meta(a.yes, true), meta(a.no, true),
    meta(a.vault, true),
    meta(pda(METADATA, 'metadata', METADATA.toBuffer(), a.yes.toBuffer()), true),
    meta(pda(METADATA, 'metadata', METADATA.toBuffer(), a.no.toBuffer()), true),
    meta(METADATA), meta(SystemProgram.programId), meta(TOKEN_PROGRAM_ID), meta(SYSVAR_RENT_PUBKEY), meta(PM_AMM),
  ], args);
  ix.keys.unshift(meta(sponsor, true, true));
  return ix;
}

function receiptInstruction(a, recovery, maintainer, reviewer, digest) {
  return instruction(a, recovery ? 4 : 1, [meta(maintainer, false, true), meta(reviewer, false, true)], digest);
}

function resolveInstruction(a) {
  return instruction(a, 2, [meta(a.authority), meta(a.market, true), meta(PM_AMM)]);
}

function ensureAta(payer, owner, mint = MINT) {
  return createAssociatedTokenAccountIdempotentInstruction(payer, ata(owner, mint), owner, mint);
}

function redeemInstructions(a, payer, sponsor) {
  const claim = instruction(a, 3, [
    meta(sponsor, true), meta(SystemProgram.programId), meta(a.authority, true), meta(a.market), meta(MINT),
    meta(a.yes, true), meta(a.no, true), meta(a.vault, true), meta(ata(a.authority, a.yes), true),
    meta(ata(a.authority, a.no), true), meta(ata(a.authority), true), meta(TOKEN_PROGRAM_ID), meta(PM_AMM),
  ]);
  return [a.yes, a.no, MINT].map((mint) => ensureAta(payer, a.authority, mint)).concat(claim);
}

function routeInstructions(a, payer, recipient) {
  return [ensureAta(payer, recipient), instruction(a, 5, [
    meta(a.authority), meta(ata(a.authority), true), meta(ata(recipient), true), meta(MINT), meta(TOKEN_PROGRAM_ID),
  ])];
}

function pledgeInstructions(a, sponsor, amount) {
  return [
    ensureAta(sponsor, a.authority, a.no),
    createTransferCheckedInstruction(ata(sponsor, a.no), a.no, ata(a.authority, a.no), sponsor, amount, 6),
  ];
}

function fundInstruction(a, sponsor, amount) {
  return instruction(a, 6, [
    meta(sponsor, true, true), meta(a.authority), meta(ata(sponsor), true), meta(ata(a.authority), true),
    meta(MINT), meta(TOKEN_PROGRAM_ID),
  ], integer(amount));
}

function extendInstruction(a, sponsor, reviewer, extension) {
  return instruction(a, 7, [meta(sponsor, false, true), meta(reviewer, false, true)], integer(extension, true));
}

function sdk(connection, signer) {
  return PmAmmClient.fromProvider(new AnchorProvider(connection, new Wallet(signer), { commitment }), PM_AMM, MINT);
}

async function clock(connection) {
  const account = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY, commitment);
  if (!account) throw new Error('The validator did not return its clock sysvar.');
  return Number(account.data.readBigInt64LE(32));
}

async function readRelay(connection, a) {
  const account = await connection.getAccountInfo(a.state, commitment);
  if (!account?.owner.equals(a.program) || account.data.length !== 275 || account.data.toString('utf8', 0, 8) !== 'RELAY001') {
    throw new Error('Unexpected RelayReserve account.');
  }
  const b = account.data;
  return {
    id: b.readBigUInt64LE(8).toString(), sponsor: new PublicKey(b.subarray(16, 48)),
    primary: new PublicKey(b.subarray(48, 80)), reviewer: new PublicKey(b.subarray(80, 112)),
    backup: new PublicKey(b.subarray(112, 144)), tradeClose: Number(b.readBigInt64LE(144)),
    primaryDeadline: Number(b.readBigInt64LE(152)), recoveryDeadline: Number(b.readBigInt64LE(160)),
    primaryDigest: b.toString('hex', 168, 200), backupDigest: b.toString('hex', 200, 232),
    primaryAt: Number(b.readBigInt64LE(232)), backupAt: Number(b.readBigInt64LE(240)), outcome: b[248],
    redeemed: b.readBigUInt64LE(250), routed: b.readBigUInt64LE(258), funded: b.readBigUInt64LE(266),
    extended: b[274] === 1,
  };
}

async function tokenAmount(connection, owner, mint = MINT) {
  const account = ata(owner, mint);
  const info = await connection.getAccountInfo(account, commitment);
  return info ? unpackAccount(account, info).amount : 0n;
}

async function marketQuote(connection, market, now, rawSpend) {
  const seconds = market.endTs.toNumber() - (now ?? await clock(connection));
  if (seconds <= 0) throw new Error('Trading is closed.');
  const x = i80f48ToNumber(market.reserveYes);
  const y = i80f48ToNumber(market.reserveNo);
  const liquidity = i80f48ToNumber(market.lZero) * Math.sqrt(seconds);
  const impliedYes = priceFromReserves(x, y, liquidity);
  const netSpend = rawSpend - Math.floor(rawSpend * 200 / 10_000);
  const { output } = estimateSwapOutput(x, y, liquidity, netSpend, 'no');
  const minOut = Math.floor(output * 0.97);
  if (!Number.isSafeInteger(minOut) || minOut < 1) throw new Error('The market did not return a usable quote.');
  return { impliedYes, minOut };
}

async function send(connection, payer, instructions, signers = []) {
  const lifetime = await connection.getLatestBlockhash(commitment);
  const transaction = new Transaction({ ...lifetime, feePayer: payer.publicKey });
  transaction.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_200_000 }), ...instructions);
  transaction.sign(payer, ...signers);
  const signature = await connection.sendRawTransaction(transaction.serialize(), { preflightCommitment: commitment });
  const { value } = await connection.confirmTransaction({ ...lifetime, signature }, commitment);
  if (value.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(value.err)}`);
  return signature;
}

module.exports = {
  MICRO, MINT, PM_AMM, addresses, clock, extendInstruction, fundInstruction, marketQuote, openInstruction,
  pledgeInstructions, readRelay, receiptInstruction, redeemInstructions, resolveInstruction, routeInstructions,
  sdk, send, tokenAmount,
};
