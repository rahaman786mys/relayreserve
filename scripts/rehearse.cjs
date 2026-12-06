const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { mkdir, readFile, rename, writeFile } = require('node:fs/promises');
const { dirname, resolve } = require('node:path');
const { Connection, Keypair, LAMPORTS_PER_SOL } = require('@solana/web3.js');
const {
  MICRO, MINT, PM_AMM, addresses, clock, extendInstruction, fundInstruction, marketQuote, openInstruction,
  pledgeInstructions, readRelay, receiptInstruction, redeemInstructions, resolveInstruction, routeInstructions,
  sdk, send, tokenAmount,
} = require('../client/relay.cjs');

const ROOT = resolve(__dirname, '..');
const LIQUIDITY = 250;
const SPEND = 40 * MICRO;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest();

function localValidator(endpoint) {
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password) {
    throw new Error('Rehearsals require an isolated Surfpool RPC at http://127.0.0.1:<port>.');
  }
  const connection = new Connection(url.href, 'confirmed');
  async function rpc(method, params) {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await response.json();
    if (!response.ok || data.error) throw new Error(`${method}: ${data.error?.message ?? response.status}`);
    return data.result;
  }
  return { connection, rpc };
}

async function setup(validator, program, wallets) {
  const { connection, rpc } = validator;
  const version = await rpc('getVersion', []);
  assert.ok(version['surfnet-version'], 'Start a Surfpool validator with the devnet datasource.');
  const [upstream, mint] = await connection.getMultipleAccountsInfo([PM_AMM, MINT]);
  assert.ok(upstream?.executable && mint, 'The validator must be able to fetch pm-AMM and mUSDC from devnet.');
  const binary = await readFile(process.env.RELAY_BINARY ?? resolve(ROOT, 'program/target/deploy/relay_reserve.so'));
  await rpc('surfnet_writeProgram', [program.toBase58(), binary.toString('hex'), 0]);
  assert.ok((await connection.getAccountInfo(program))?.executable, 'RelayReserve program was not installed.');
  for (const wallet of Object.values(wallets)) {
    await rpc('surfnet_setAccount', [wallet.publicKey.toBase58(), { lamports: 3 * LAMPORTS_PER_SOL }]);
  }
  for (const name of ['sponsor', 'maker']) {
    await rpc('surfnet_setTokenAccount', [wallets[name].publicKey.toBase58(), MINT.toBase58(), { amount: 1_000 * MICRO }]);
  }
  return { version: version['surfnet-version'], binaryHash: sha256(binary).toString('hex') };
}

async function advance(validator, timestamp, before) {
  await validator.rpc('surfnet_timeTravel', [{ absoluteTimestamp: timestamp * 1000 }]);
  const now = await clock(validator.connection);
  assert.ok(now >= timestamp && now < before, `Expected time in [${timestamp}, ${before}); got ${now}.`);
}

async function expectRelayError(action, reason, run, label) {
  await assert.rejects(action, (error) => {
    assert.ok(error.logs?.some((line) => line.includes(`RelayReserve: ${reason}`)),
      `Expected ${reason}; got ${error.message}\n${error.logs?.join('\n') ?? ''}`);
    return true;
  });
  run.guards.push({ label, reason });
}

function recordSteps(connection) {
  const steps = [];
  async function add(id, submitted) {
    const signature = await submitted;
    const tx = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    assert.ok(tx?.meta && tx.meta.err === null, `Missing successful transaction for ${id}: ${signature}`);
    steps.push({ id, signature, slot: tx.slot, timestamp: tx.blockTime });
    console.log(`  ${id.padEnd(10)} slot ${tx.slot}  ${signature}`);
  }
  return { steps, add };
}

async function openAndTrade(connection, program, wallets, title, add) {
  const { sponsor, primary, reviewer, backup, maker } = wallets;
  const id = randomBytes(6).readUIntLE(0, 6);
  const now = await clock(connection);
  const deadlines = { tradeClose: now + 420, primaryDeadline: now + 540, recoveryDeadline: now + 780 };
  const terms = { id, title, ...deadlines, sponsor: sponsor.publicKey,
    primary: primary.publicKey, reviewer: reviewer.publicKey, backup: backup.publicKey };
  const a = addresses(program, id);
  const makerClient = sdk(connection, maker);
  const sponsorClient = sdk(connection, sponsor);

  await add('open', send(connection, sponsor, [openInstruction(a, terms)]));
  const relay = await readRelay(connection, a);
  assert.equal(relay.id, String(id));
  for (const role of ['sponsor', 'primary', 'reviewer', 'backup']) assert.ok(relay[role].equals(terms[role]));
  for (const [key, value] of Object.entries(deadlines)) assert.equal(relay[key], value);
  assert.ok((await sponsorClient.fetchMarket(a.market)).authority.equals(a.authority));

  await add('seed', makerClient.send.depositLiquidity(a.market, LIQUIDITY));
  const before = await marketQuote(connection, await sponsorClient.fetchMarket(a.market), null, SPEND);
  await add('trade', sponsorClient.send.swap(a.market, 'usdcToNo', SPEND, before.minOut));
  const after = await marketQuote(connection, await sponsorClient.fetchMarket(a.market), null, SPEND);
  assert.ok(Math.abs(before.impliedYes - 0.5) < 0.001 && after.impliedYes < before.impliedYes, 'Buying NO must lower the YES price.');

  const pledged = await tokenAmount(connection, sponsor.publicKey, a.no);
  assert.ok(pledged >= BigInt(before.minOut));
  await add('pledge', send(connection, sponsor, pledgeInstructions(a, sponsor.publicKey, pledged)));
  assert.equal(await tokenAmount(connection, sponsor.publicKey, a.no), 0n);
  assert.equal(await tokenAmount(connection, a.authority, a.no), pledged);
  const fees = await tokenAmount(connection, a.authority);
  assert.equal(fees, BigInt(SPEND / 100), 'A 1% creator fee must flow into this reserve.');

  const guardLog = { guards: [] };
  const funded = BigInt(5 * MICRO);
  const reserveBefore = await tokenAmount(connection, a.authority);
  await add('fund', send(connection, sponsor, [fundInstruction(a, sponsor.publicKey, funded)]));
  assert.equal((await readRelay(connection, a)).funded, funded);
  assert.equal(await tokenAmount(connection, a.authority), reserveBefore + funded);

  const originalPrimary = deadlines.primaryDeadline;
  const extension = 120;
  await add('extend', send(connection, sponsor,
    [extendInstruction(a, sponsor.publicKey, reviewer.publicKey, extension)], [reviewer]));
  const extended = await readRelay(connection, a);
  assert.ok(extended.extended);
  assert.equal(extended.primaryDeadline, originalPrimary + extension);
  assert.equal(extended.recoveryDeadline, deadlines.recoveryDeadline + extension);
  deadlines.primaryDeadline += extension;
  deadlines.recoveryDeadline += extension;
  await expectRelayError(() => send(connection, sponsor,
    [extendInstruction(a, sponsor.publicKey, reviewer.publicKey, extension)], [reviewer]),
  'AlreadyExtended', guardLog, 'extend the same market twice');

  return {
    a, deadlines, originalPrimary, extension, pledged, fees, funded, guards: guardLog.guards,
    odds: { yesBefore: before.impliedYes, yesAfter: after.impliedYes },
  };
}

async function primaryDecision(validator, wallets, run, shipped, add) {
  const { connection } = validator;
  const { a, deadlines } = run;
  const { primary, reviewer, sponsor, keeper } = wallets;
  const artifact = 'Fieldnote SDK v2.4: primary release, rehearsal artifact';
  const digest = sha256(artifact);
  const record = (signer) => send(connection, keeper,
    [receiptInstruction(a, false, primary.publicKey, signer.publicKey, digest)], [primary, signer]);

  await expectRelayError(() => send(connection, keeper, [resolveInstruction(a)]), 'WrongWindow', run,
    'resolve before the primary deadline');
  if (shipped) {
    await expectRelayError(() => record(reviewer), 'WrongWindow', run, 'primary receipt before trading closes');
    await advance(validator, deadlines.tradeClose + 2, deadlines.primaryDeadline);
    await expectRelayError(() => record(sponsor), 'WrongSigner', run, 'primary receipt signed by the sponsor');
    await advance(validator, run.originalPrimary + 2, deadlines.primaryDeadline);
    await add('primary', record(reviewer));
    const relay = await readRelay(connection, a);
    assert.equal(relay.primaryDigest, digest.toString('hex'));
    assert.ok(relay.primaryAt >= run.originalPrimary && relay.primaryAt < deadlines.primaryDeadline,
      'The receipt lands after the original deadline and inside the extension.');
  }

  await advance(validator, deadlines.primaryDeadline + 2, deadlines.recoveryDeadline);
  if (!shipped) await expectRelayError(() => record(reviewer), 'WrongWindow', run, 'recovery receipt before the primary deadline');
  await add('settle', send(connection, keeper, [resolveInstruction(a)]));
  const outcome = shipped ? 1 : 2;
  const market = await sdk(connection, keeper).fetchMarket(a.market);
  const relay = await readRelay(connection, a);
  assert.equal(relay.outcome, outcome);
  assert.ok(market.resolved && market.winningSide === outcome, 'Relay and pm-AMM must agree on the outcome.');
  return shipped ? { digest: relay.primaryDigest, timestamp: relay.primaryAt, artifact } : null;
}

async function approveRecovery(connection, wallets, run, add) {
  const { a, deadlines } = run;
  const { keeper, backup, reviewer } = wallets;
  const artifact = 'Fieldnote SDK v2.4: backup release, rehearsal artifact';
  const digest = sha256(artifact);
  const pay = () => send(connection, keeper, routeInstructions(a, keeper.publicKey, backup.publicKey));
  await expectRelayError(pay, 'RecoveryPending', run, 'route before the recovery is approved');
  assert.equal(await tokenAmount(connection, backup.publicKey), 0n);
  await add('recovery', send(connection, keeper,
    [receiptInstruction(a, true, backup.publicKey, reviewer.publicKey, digest)], [backup, reviewer]));
  const relay = await readRelay(connection, a);
  assert.equal(relay.backupDigest, digest.toString('hex'));
  assert.ok(relay.backupAt >= deadlines.primaryDeadline && relay.backupAt < deadlines.recoveryDeadline);
  return { digest: relay.backupDigest, timestamp: relay.backupAt, artifact };
}

async function settleReserve(connection, wallets, run, shipped, add) {
  const { a, pledged, fees, funded } = run;
  const { keeper, sponsor, backup } = wallets;
  const credit = shipped ? 0n : pledged;
  const recipient = shipped ? sponsor : backup;
  const other = shipped ? backup : sponsor;
  const redeem = () => send(connection, keeper, redeemInstructions(a, keeper.publicKey, sponsor.publicKey));
  await add('redeem', redeem());
  assert.equal((await readRelay(connection, a)).redeemed, credit);
  assert.equal(await tokenAmount(connection, a.authority), credit + fees + funded);
  assert.equal(await tokenAmount(connection, a.authority, a.no), 0n);

  const receipt = shipped ? null : await approveRecovery(connection, wallets, run, add);
  const payout = credit + fees + funded;
  const before = await tokenAmount(connection, recipient.publicKey);
  const otherBefore = await tokenAmount(connection, other.publicKey);
  const route = (owner) => send(connection, keeper, routeInstructions(a, keeper.publicKey, owner));
  await expectRelayError(() => route(other.publicKey), 'WrongAccount', run, 'route to an account that is not the recipient');
  await add('route', route(recipient.publicKey));
  assert.equal(await tokenAmount(connection, recipient.publicKey), before + payout);
  assert.equal(await tokenAmount(connection, other.publicKey), otherBefore);
  assert.equal(await tokenAmount(connection, a.authority), 0n);
  await redeem();
  await route(recipient.publicKey);
  const relay = await readRelay(connection, a);
  assert.equal(relay.redeemed, credit);
  assert.equal(relay.routed, payout);
  assert.equal(await tokenAmount(connection, recipient.publicKey), before + payout);
  return { receipt, paid: shipped ? 0n : payout, returned: shipped ? payout : 0n, redeemed: credit };
}

async function rehearse(validator, program, wallets, shipped) {
  const { connection } = validator;
  const { add, steps } = recordSteps(connection);
  const title = 'Fieldnote SDK v2.4';
  const path = shipped ? 'shipped' : 'recovery';
  console.log(`${title} / ${path}`);
  const run = await openAndTrade(connection, program, wallets, title, add);
  const primary = await primaryDecision(validator, wallets, run, shipped, add);
  const { receipt, paid, returned, redeemed } = await settleReserve(connection, wallets, run, shipped, add);
  return {
    path, title, market: run.a.market.toBase58(), state: run.a.state.toBase58(),
    authority: run.a.authority.toBase58(), deadlines: run.deadlines, odds: run.odds, steps,
    guards: run.guards, originalPrimary: run.originalPrimary, extension: run.extension,
    roles: Object.fromEntries(Object.entries(wallets).map(([role, wallet]) => [role, wallet.publicKey.toBase58()])),
    receipts: { primary, recovery: receipt },
    amounts: {
      liquidity: String(LIQUIDITY * MICRO), spent: String(SPEND), pledged: String(run.pledged),
      redeemed: String(redeemed), funded: String(run.funded), fees: String(run.fees), paid: String(paid),
      returned: String(returned),
    },
  };
}

async function main() {
  const validator = localValidator(process.env.RELAY_RPC ?? 'http://127.0.0.1:18999');
  const program = Keypair.generate().publicKey;
  const roles = ['sponsor', 'primary', 'reviewer', 'backup', 'maker', 'keeper'];
  const wallets = Object.fromEntries(roles.map((role) => [role, Keypair.generate()]));
  const { version, binaryHash } = await setup(validator, program, wallets);
  const runs = [];
  runs.push(await rehearse(validator, program, wallets, false));
  // A different backup wallet keeps balances independent across the runs.
  wallets.backup = Keypair.generate();
  await validator.rpc('surfnet_setAccount', [wallets.backup.publicKey.toBase58(), { lamports: LAMPORTS_PER_SOL }]);
  runs.push(await rehearse(validator, program, wallets, true));
  const output = resolve(ROOT, 'public/rehearsal.json');
  const evidence = {
    schema: 1, cluster: 'Surfpool devnet fork', version, capturedAt: new Date().toISOString(),
    program: program.toBase58(), marketProgram: PM_AMM.toBase58(), mockUsdc: MINT.toBase58(), binaryHash, runs,
  };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(`${output}.tmp`, `${JSON.stringify(evidence, null, 2)}\n`);
  await rename(`${output}.tmp`, output);
  console.log(`Both scenarios passed. Replay written to ${output}`);
}

main().catch((error) => {
  console.error(error);
  if (error.logs) console.error(error.logs.join('\n'));
  process.exitCode = 1;
});
