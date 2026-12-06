mod market;
mod state;

use borsh::BorshDeserialize;
use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint,
    entrypoint::ProgramResult,
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    sysvar::Sysvar,
};
use solana_system_interface::{instruction as system, program as system_program};
use state::{OpenArgs, Relay, RelayError, SPACE};

entrypoint!(process_instruction);

fn process_instruction(program: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    match data.split_first() {
        Some((&0, args)) => open(program, accounts, OpenArgs::try_from_slice(args)?),
        Some((&1, digest)) => record(program, accounts, false, digest),
        Some((&2, [])) => resolve(program, accounts),
        Some((&3, [])) => redeem(program, accounts),
        Some((&4, digest)) => record(program, accounts, true, digest),
        Some((&5, [])) => route(program, accounts),
        Some((&6, args)) => fund(program, accounts, u64_arg(args)?),
        Some((&7, args)) => extend(program, accounts, i64_arg(args)?),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

fn u64_arg(args: &[u8]) -> Result<u64, ProgramError> {
    args.try_into()
        .map(u64::from_le_bytes)
        .map_err(|_| ProgramError::InvalidInstructionData)
}

fn i64_arg(args: &[u8]) -> Result<i64, ProgramError> {
    args.try_into()
        .map(i64::from_le_bytes)
        .map_err(|_| ProgramError::InvalidInstructionData)
}

fn open(program: &Pubkey, accounts: &[AccountInfo], args: OpenArgs) -> ProgramResult {
    let [sponsor, state, swap_accounts @ ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let [authority, _, _, _, _, _, _, _, _, system, _, _, _] = swap_accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    if !sponsor.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    let id = args.id.to_le_bytes();
    let (address, bump) = Pubkey::find_program_address(&[b"relay", &id], program);
    let (authority_address, authority_bump) =
        Pubkey::find_program_address(&[b"authority", state.key.as_ref()], program);
    if *state.key != address || *authority.key != authority_address {
        return Err(RelayError::WrongAccount.into());
    }
    let relay = Relay::new(
        &args,
        Clock::get()?.unix_timestamp,
        *sponsor.key,
        authority_bump,
    )?;
    allocate_state(program, sponsor, state, system, &[b"relay", &id, &[bump]])?;
    market::open(
        swap_accounts,
        sponsor,
        &args,
        &[b"authority", state.key.as_ref(), &[authority_bump]],
    )?;
    relay.store(state)
}

fn allocate_state<'a>(
    program: &Pubkey,
    sponsor: &AccountInfo<'a>,
    state: &AccountInfo<'a>,
    system: &AccountInfo<'a>,
    seeds: &[&[u8]],
) -> ProgramResult {
    market::check_program(system, &system_program::ID)?;
    if !state.data_is_empty() || state.owner != &system_program::ID {
        return Err(ProgramError::AccountAlreadyInitialized);
    }
    let top_up = Rent::get()?
        .minimum_balance(SPACE)
        .saturating_sub(state.lamports());
    if top_up > 0 {
        invoke(
            &system::transfer(sponsor.key, state.key, top_up),
            &[sponsor.clone(), state.clone(), system.clone()],
        )?;
    }
    invoke_signed(
        &system::allocate(state.key, SPACE as u64),
        &[state.clone(), system.clone()],
        &[seeds],
    )?;
    invoke_signed(
        &system::assign(state.key, program),
        &[state.clone(), system.clone()],
        &[seeds],
    )
}

fn record(
    program: &Pubkey,
    accounts: &[AccountInfo],
    recovery: bool,
    digest: &[u8],
) -> ProgramResult {
    let [state, maintainer, reviewer] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let mut relay = Relay::load(state, program)?;
    let expected = if recovery {
        relay.backup
    } else {
        relay.primary
    };
    if *maintainer.key != expected
        || *reviewer.key != relay.reviewer
        || !maintainer.is_signer
        || !reviewer.is_signer
    {
        return Err(RelayError::WrongSigner.into());
    }
    relay.record(
        recovery,
        Clock::get()?.unix_timestamp,
        digest
            .try_into()
            .map_err(|_| ProgramError::InvalidInstructionData)?,
    )?;
    relay.store(state)
}

fn fund(program: &Pubkey, accounts: &[AccountInfo], amount: u64) -> ProgramResult {
    let [state, sponsor, authority, sponsor_collateral, reserve_collateral, mint, token] = accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let mut relay = Relay::load(state, program)?;
    if sponsor.key != &relay.sponsor || !sponsor.is_signer {
        return Err(RelayError::WrongSigner.into());
    }
    let bump = [relay.authority_bump];
    let seeds = authority_seeds(state.key, &bump);
    check_authority(program, authority, &seeds)?;
    if mint.key != &market::COLLATERAL {
        return Err(RelayError::WrongAccount.into());
    }
    market::check_ata(sponsor_collateral, sponsor.key, mint.key)?;
    market::check_ata(reserve_collateral, authority.key, mint.key)?;
    relay.fund(Clock::get()?.unix_timestamp, amount)?;
    market::transfer(
        sponsor_collateral,
        reserve_collateral,
        sponsor,
        mint,
        token,
        amount,
        None,
    )?;
    relay.store(state)
}

fn extend(program: &Pubkey, accounts: &[AccountInfo], extension: i64) -> ProgramResult {
    let [state, sponsor, reviewer] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let mut relay = Relay::load(state, program)?;
    if sponsor.key != &relay.sponsor
        || reviewer.key != &relay.reviewer
        || !sponsor.is_signer
        || !reviewer.is_signer
    {
        return Err(RelayError::WrongSigner.into());
    }
    relay.extend(Clock::get()?.unix_timestamp, extension)?;
    relay.store(state)
}

fn authority_seeds<'a>(state: &'a Pubkey, bump: &'a [u8; 1]) -> [&'a [u8]; 3] {
    [b"authority", state.as_ref(), bump]
}

fn check_authority(program: &Pubkey, authority: &AccountInfo, seeds: &[&[u8]]) -> ProgramResult {
    if *authority.key != Pubkey::create_program_address(seeds, program)?
        || authority.owner != &system_program::ID
    {
        return Err(RelayError::WrongAccount.into());
    }
    Ok(())
}

fn resolve(program: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let [state, cpi_accounts @ ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let [authority, market_account, pm] = cpi_accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let mut relay = Relay::load(state, program)?;
    market::check_market(market_account, relay.id)?;
    market::check_program(pm, &market::PM_AMM)?;
    let bump = [relay.authority_bump];
    let seeds = authority_seeds(state.key, &bump);
    check_authority(program, authority, &seeds)?;
    if relay.outcome == 0 {
        let outcome = relay.verdict(Clock::get()?.unix_timestamp)?;
        market::resolve(
            cpi_accounts,
            market_account.key,
            authority.key,
            outcome,
            &seeds,
        )?;
        relay.outcome = outcome;
        relay.store(state)?;
    }
    Ok(())
}

fn redeem(program: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let [state, sponsor, system, cpi_accounts @ ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let [authority, market_account, collateral, yes, no, _, reserve_yes, reserve_no, reserve_collateral, _, pm] =
        cpi_accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let mut relay = Relay::load(state, program)?;
    if relay.outcome == 0 {
        return Err(RelayError::Unresolved.into());
    }
    market::check_market(market_account, relay.id)?;
    market::check_program(pm, &market::PM_AMM)?;
    let bump = [relay.authority_bump];
    let seeds = authority_seeds(state.key, &bump);
    check_authority(program, authority, &seeds)?;
    if sponsor.key != &relay.sponsor || collateral.key != &market::COLLATERAL {
        return Err(RelayError::WrongAccount.into());
    }
    market::check_ata(reserve_yes, authority.key, yes.key)?;
    market::check_ata(reserve_no, authority.key, no.key)?;
    market::check_ata(reserve_collateral, authority.key, collateral.key)?;
    let yes_amount = market::balance(reserve_yes, authority.key, yes.key)?;
    let no_amount = market::balance(reserve_no, authority.key, no.key)?;
    if yes_amount == 0 && no_amount == 0 {
        return Ok(());
    }
    let before = market::balance(reserve_collateral, authority.key, collateral.key)?;
    market::redeem(cpi_accounts, &seeds)?;
    let after = market::balance(reserve_collateral, authority.key, collateral.key)?;
    let payout = after
        .checked_sub(before)
        .ok_or(ProgramError::ArithmeticOverflow)?;
    relay.redeemed = relay
        .redeemed
        .checked_add(payout)
        .ok_or(ProgramError::ArithmeticOverflow)?;
    market::refund_rent(authority, sponsor, system, &seeds)?;
    relay.store(state)
}

fn route(program: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let [state, authority, source, destination, mint, token] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let mut relay = Relay::load(state, program)?;
    let recipient = relay.recipient(Clock::get()?.unix_timestamp)?;
    let bump = [relay.authority_bump];
    let seeds = authority_seeds(state.key, &bump);
    check_authority(program, authority, &seeds)?;
    if mint.key != &market::COLLATERAL {
        return Err(RelayError::WrongAccount.into());
    }
    market::check_ata(source, authority.key, mint.key)?;
    market::check_ata(destination, &recipient, mint.key)?;
    let amount = market::balance(source, authority.key, mint.key)?;
    if amount > 0 {
        market::balance(destination, &recipient, mint.key)?;
        market::transfer(source, destination, authority, mint, token, amount, Some(&seeds))?;
        relay.routed = relay
            .routed
            .checked_add(amount)
            .ok_or(ProgramError::ArithmeticOverflow)?;
        relay.store(state)?;
    }
    Ok(())
}
