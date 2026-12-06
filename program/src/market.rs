use solana_program::{
    account_info::AccountInfo,
    instruction::{AccountMeta, Instruction},
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    program_pack::Pack,
    pubkey,
    pubkey::Pubkey,
};
use solana_system_interface::{instruction as system, program as system_program};
use spl_token_interface::{instruction::transfer_checked, state::Account as TokenAccount};

use crate::state::{OpenArgs, RelayError};

pub const PM_AMM: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
pub const COLLATERAL: Pubkey = pubkey!("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const ATA_PROGRAM: Pubkey = pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

// Discriminators from @pm-amm/sdk 0.2.0's published Anchor IDL.
const INITIALIZE: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];
const RESOLVE: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];
const CLAIM: [u8; 8] = [161, 215, 24, 59, 14, 236, 242, 221];
const MARKET_RENT_BUDGET: u64 = 50_000_000;

pub fn address(id: u64) -> Pubkey {
    Pubkey::find_program_address(&[b"market", &id.to_le_bytes()], &PM_AMM).0
}

pub fn check_market(account: &AccountInfo, id: u64) -> Result<(), ProgramError> {
    if account.owner != &PM_AMM || *account.key != address(id) {
        return Err(RelayError::WrongAccount.into());
    }
    Ok(())
}

pub fn check_program(account: &AccountInfo, key: &Pubkey) -> Result<(), ProgramError> {
    if account.key != key || !account.executable {
        return Err(ProgramError::IncorrectProgramId);
    }
    Ok(())
}

pub fn check_ata(account: &AccountInfo, owner: &Pubkey, mint: &Pubkey) -> Result<(), ProgramError> {
    let expected = Pubkey::find_program_address(
        &[
            owner.as_ref(),
            spl_token_interface::ID.as_ref(),
            mint.as_ref(),
        ],
        &ATA_PROGRAM,
    )
    .0;
    if *account.key != expected {
        return Err(RelayError::WrongAccount.into());
    }
    Ok(())
}

pub fn balance(account: &AccountInfo, owner: &Pubkey, mint: &Pubkey) -> Result<u64, ProgramError> {
    if account.data_is_empty() && account.owner == &system_program::ID {
        return Ok(0);
    }
    if account.owner != &spl_token_interface::ID {
        return Err(RelayError::WrongAccount.into());
    }
    let token = TokenAccount::unpack(&account.try_borrow_data()?)?;
    if token.owner != *owner || token.mint != *mint {
        return Err(RelayError::WrongAccount.into());
    }
    Ok(token.amount)
}

pub fn open<'a>(
    accounts: &[AccountInfo<'a>],
    sponsor: &AccountInfo<'a>,
    args: &OpenArgs,
    seeds: &[&[u8]],
) -> Result<(), ProgramError> {
    let [authority, market, collateral, yes, no, vault, yes_meta, no_meta, metadata, system, token, rent, pm] =
        accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    check_program(pm, &PM_AMM)?;
    check_program(system, &system_program::ID)?;
    if *market.key != address(args.id) || *collateral.key != COLLATERAL {
        return Err(RelayError::WrongAccount.into());
    }

    invoke(
        &system::transfer(sponsor.key, authority.key, MARKET_RENT_BUDGET),
        &[sponsor.clone(), authority.clone(), system.clone()],
    )?;

    let mut data = INITIALIZE.to_vec();
    data.extend_from_slice(&args.id.to_le_bytes());
    data.extend_from_slice(&args.trade_close.to_le_bytes());
    data.extend_from_slice(&(args.name.len() as u32).to_le_bytes());
    data.extend_from_slice(args.name.as_bytes());
    data.extend_from_slice(&5000_u16.to_le_bytes());
    let ix = Instruction::new_with_bytes(
        PM_AMM,
        &data,
        vec![
            AccountMeta::new(*authority.key, true),
            AccountMeta::new(*market.key, false),
            AccountMeta::new_readonly(*collateral.key, false),
            AccountMeta::new(*yes.key, false),
            AccountMeta::new(*no.key, false),
            AccountMeta::new(*vault.key, false),
            AccountMeta::new(*yes_meta.key, false),
            AccountMeta::new(*no_meta.key, false),
            AccountMeta::new_readonly(*metadata.key, false),
            AccountMeta::new_readonly(*system.key, false),
            AccountMeta::new_readonly(*token.key, false),
            AccountMeta::new_readonly(*rent.key, false),
        ],
    );
    invoke_signed(&ix, accounts, &[seeds])?;
    refund_rent(authority, sponsor, system, seeds)
}

pub fn resolve(
    accounts: &[AccountInfo],
    market: &Pubkey,
    authority: &Pubkey,
    outcome: u8,
    seeds: &[&[u8]],
) -> Result<(), ProgramError> {
    let mut data = RESOLVE.to_vec();
    data.push(outcome - 1); // Relay stores 0 = pending; pm-AMM uses enum tags 0 = YES, 1 = NO.
    let ix = Instruction::new_with_bytes(
        PM_AMM,
        &data,
        vec![
            AccountMeta::new_readonly(*authority, true),
            AccountMeta::new(*market, false),
        ],
    );
    invoke_signed(&ix, accounts, &[seeds])
}

pub fn redeem(accounts: &[AccountInfo], seeds: &[&[u8]]) -> Result<(), ProgramError> {
    // Accounts before the program are in the order required by claim_winnings.
    let mut data = CLAIM.to_vec();
    data.extend_from_slice(&0_u64.to_le_bytes()); // Upstream burns the entire position.
    let metas = accounts[..10]
        .iter()
        .enumerate()
        .map(|(index, account)| match index {
            1 | 2 | 9 => AccountMeta::new_readonly(*account.key, false),
            _ => AccountMeta::new(*account.key, index == 0),
        })
        .collect();
    invoke_signed(
        &Instruction::new_with_bytes(PM_AMM, &data, metas),
        accounts,
        &[seeds],
    )
}

pub fn transfer<'a>(
    source: &AccountInfo<'a>,
    destination: &AccountInfo<'a>,
    authority: &AccountInfo<'a>,
    mint: &AccountInfo<'a>,
    token: &AccountInfo<'a>,
    amount: u64,
    seeds: Option<&[&[u8]]>,
) -> Result<(), ProgramError> {
    check_program(token, &spl_token_interface::ID)?;
    let ix = transfer_checked(
        token.key,
        source.key,
        mint.key,
        destination.key,
        authority.key,
        &[],
        amount,
        6,
    )?;
    let accounts = [
        source.clone(),
        mint.clone(),
        destination.clone(),
        authority.clone(),
        token.clone(),
    ];
    match seeds {
        Some(seeds) => invoke_signed(&ix, &accounts, &[seeds]),
        None => invoke(&ix, &accounts),
    }
}

pub fn refund_rent<'a>(
    authority: &AccountInfo<'a>,
    sponsor: &AccountInfo<'a>,
    system: &AccountInfo<'a>,
    seeds: &[&[u8]],
) -> Result<(), ProgramError> {
    let lamports = authority.lamports();
    if lamports == 0 {
        return Ok(());
    }
    check_program(system, &system_program::ID)?;
    invoke_signed(
        &system::transfer(authority.key, sponsor.key, lamports),
        &[authority.clone(), sponsor.clone(), system.clone()],
        &[seeds],
    )
}
