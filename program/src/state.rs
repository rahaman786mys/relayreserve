use borsh::{BorshDeserialize, BorshSerialize};
use solana_program::{account_info::AccountInfo, program_error::ProgramError, pubkey::Pubkey};

pub const TAG: [u8; 8] = *b"RELAY001";
pub const SPACE: usize = 275;
pub const YES: u8 = 1;
pub const NO: u8 = 2;
pub const MAX_EXTENSION: i64 = 7 * 86_400;

#[derive(Clone, Copy, Debug)]
#[repr(u32)]
pub enum RelayError {
    InvalidTerms = 1,
    WrongAccount,
    WrongWindow,
    WrongSigner,
    InvalidDigest,
    ReceiptExists,
    PrimaryShipped,
    Unresolved,
    RecoveryPending,
    AlreadyExtended,
}

impl From<RelayError> for ProgramError {
    fn from(error: RelayError) -> Self {
        solana_program::msg!("RelayReserve: {:?}", error);
        Self::Custom(error as u32)
    }
}

#[derive(BorshDeserialize)]
pub struct OpenArgs {
    pub id: u64,
    pub primary: Pubkey,
    pub reviewer: Pubkey,
    pub backup: Pubkey,
    pub trade_close: i64,
    pub primary_deadline: i64,
    pub recovery_deadline: i64,
    pub name: String,
}

#[derive(BorshDeserialize, BorshSerialize)]
pub struct Relay {
    tag: [u8; 8],
    pub id: u64,
    pub sponsor: Pubkey,
    pub primary: Pubkey,
    pub reviewer: Pubkey,
    pub backup: Pubkey,
    pub trade_close: i64,
    pub primary_deadline: i64,
    pub recovery_deadline: i64,
    pub primary_digest: [u8; 32],
    pub backup_digest: [u8; 32],
    pub primary_at: i64,
    pub backup_at: i64,
    pub outcome: u8,
    pub authority_bump: u8,
    pub redeemed: u64,
    pub routed: u64,
    pub funded: u64,
    pub extended: bool,
}

impl Relay {
    pub fn new(
        args: &OpenArgs,
        now: i64,
        sponsor: Pubkey,
        authority_bump: u8,
    ) -> Result<Self, ProgramError> {
        if args.trade_close <= now.saturating_add(300)
            || args.primary_deadline <= args.trade_close
            || args.recovery_deadline <= args.primary_deadline
            || args.recovery_deadline > now.saturating_add(30 * 86_400)
            || args.primary == args.backup
            || args.primary == args.reviewer
            || args.backup == args.reviewer
            || [args.primary, args.reviewer, args.backup].contains(&Pubkey::default())
            || args.name.trim().is_empty()
            || args.name.len() > 64
            || args.name.contains('\0')
        {
            return Err(RelayError::InvalidTerms.into());
        }
        Ok(Self {
            tag: TAG,
            id: args.id,
            sponsor,
            primary: args.primary,
            reviewer: args.reviewer,
            backup: args.backup,
            trade_close: args.trade_close,
            primary_deadline: args.primary_deadline,
            recovery_deadline: args.recovery_deadline,
            primary_digest: [0; 32],
            backup_digest: [0; 32],
            primary_at: 0,
            backup_at: 0,
            outcome: 0,
            authority_bump,
            redeemed: 0,
            routed: 0,
            funded: 0,
            extended: false,
        })
    }

    pub fn load(account: &AccountInfo, program: &Pubkey) -> Result<Self, ProgramError> {
        if account.owner != program {
            return Err(ProgramError::IncorrectProgramId);
        }
        let relay = Self::try_from_slice(&account.try_borrow_data()?)?;
        if relay.tag != TAG {
            return Err(ProgramError::InvalidAccountData);
        }
        Ok(relay)
    }

    pub fn store(&self, account: &AccountInfo) -> Result<(), ProgramError> {
        self.serialize(&mut &mut account.try_borrow_mut_data()?[..])?;
        Ok(())
    }

    pub fn record(
        &mut self,
        recovery: bool,
        now: i64,
        digest: [u8; 32],
    ) -> Result<(), ProgramError> {
        if digest == [0; 32] {
            return Err(RelayError::InvalidDigest.into());
        }
        let (starts, ends, existing, timestamp) = if recovery {
            if self.primary_digest != [0; 32] {
                return Err(RelayError::PrimaryShipped.into());
            }
            (
                self.primary_deadline,
                self.recovery_deadline,
                &mut self.backup_digest,
                &mut self.backup_at,
            )
        } else {
            (
                self.trade_close,
                self.primary_deadline,
                &mut self.primary_digest,
                &mut self.primary_at,
            )
        };
        if !(starts..ends).contains(&now) {
            return Err(RelayError::WrongWindow.into());
        }
        if *existing != [0; 32] {
            return Err(RelayError::ReceiptExists.into());
        }
        *existing = digest;
        *timestamp = now;
        Ok(())
    }

    pub fn verdict(&self, now: i64) -> Result<u8, ProgramError> {
        if now < self.primary_deadline {
            return Err(RelayError::WrongWindow.into());
        }
        Ok(if self.primary_digest == [0; 32] {
            NO
        } else {
            YES
        })
    }

    pub fn recipient(&self, now: i64) -> Result<Pubkey, ProgramError> {
        match self.outcome {
            YES => Ok(self.sponsor),
            NO if self.backup_digest != [0; 32] => Ok(self.backup),
            NO if now >= self.recovery_deadline => Ok(self.sponsor),
            NO => Err(RelayError::RecoveryPending.into()),
            _ => Err(RelayError::Unresolved.into()),
        }
    }

    pub fn fund(&mut self, now: i64, amount: u64) -> Result<(), ProgramError> {
        if amount == 0 {
            return Err(RelayError::InvalidTerms.into());
        }
        if now >= self.primary_deadline {
            return Err(RelayError::WrongWindow.into());
        }
        self.funded = self
            .funded
            .checked_add(amount)
            .ok_or(ProgramError::ArithmeticOverflow)?;
        Ok(())
    }

    pub fn extend(&mut self, now: i64, extension: i64) -> Result<(), ProgramError> {
        if self.extended {
            return Err(RelayError::AlreadyExtended.into());
        }
        if extension <= 0 || extension > MAX_EXTENSION {
            return Err(RelayError::InvalidTerms.into());
        }
        if now >= self.primary_deadline {
            return Err(RelayError::WrongWindow.into());
        }
        self.primary_deadline = self
            .primary_deadline
            .checked_add(extension)
            .ok_or(ProgramError::ArithmeticOverflow)?;
        self.recovery_deadline = self
            .recovery_deadline
            .checked_add(extension)
            .ok_or(ProgramError::ArithmeticOverflow)?;
        self.extended = true;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn relay() -> Relay {
        let args = OpenArgs {
            id: 42,
            primary: Pubkey::new_unique(),
            reviewer: Pubkey::new_unique(),
            backup: Pubkey::new_unique(),
            trade_close: 500,
            primary_deadline: 600,
            recovery_deadline: 700,
            name: "Release".into(),
        };
        Relay::new(&args, 100, Pubkey::new_unique(), 255).unwrap()
    }

    #[test]
    fn exact_windows_and_storage_layout() {
        let mut relay = relay();
        assert!(relay.record(false, 499, [1; 32]).is_err());
        assert!(relay.verdict(599).is_err());
        assert!(relay.record(false, 600, [1; 32]).is_err());
        relay.record(false, 500, [1; 32]).unwrap();
        assert!(relay.record(false, 501, [2; 32]).is_err());
        assert!(relay.record(true, 600, [2; 32]).is_err());
        relay.outcome = relay.verdict(600).unwrap();
        assert_eq!(relay.outcome, YES);
        assert_eq!(relay.recipient(600).unwrap(), relay.sponsor);
        assert_eq!(relay.try_to_vec().unwrap().len(), SPACE);
    }

    #[test]
    fn missed_deadline_routes_only_after_approval_or_expiry() {
        let mut relay = relay();
        relay.outcome = relay.verdict(600).unwrap();
        assert_eq!(relay.outcome, NO);
        assert!(relay.recipient(699).is_err());
        assert_eq!(relay.recipient(700).unwrap(), relay.sponsor);
        assert!(relay.record(true, 599, [2; 32]).is_err());
        assert!(relay.record(true, 700, [2; 32]).is_err());
        relay.record(true, 600, [2; 32]).unwrap();
        assert_eq!(relay.recipient(600).unwrap(), relay.backup);
        assert_eq!(relay.recipient(701).unwrap(), relay.backup);
    }

    #[test]
    fn funding_and_extension_are_bounded() {
        let mut relay = relay();
        assert!(relay.fund(500, 0).is_err());
        assert!(relay.fund(600, 10).is_err());
        relay.fund(500, 25).unwrap();
        assert_eq!(relay.funded, 25);

        assert!(relay.extend(500, 0).is_err());
        assert!(relay.extend(500, MAX_EXTENSION + 1).is_err());
        assert!(relay.extend(600, 60).is_err());
        relay.extend(500, 60).unwrap();
        assert!(relay.extended);
        assert_eq!(relay.primary_deadline, 660);
        assert_eq!(relay.recovery_deadline, 760);
        assert_eq!(relay.extend(500, 60).unwrap_err(), ProgramError::Custom(RelayError::AlreadyExtended as u32));
        relay.record(false, 659, [1; 32]).unwrap();
        assert_eq!(relay.try_to_vec().unwrap().len(), SPACE);
    }

    #[test]
    fn terms_are_validated() {
        let now = 100;
        let sponsor = Pubkey::new_unique();
        let valid = || OpenArgs {
            id: 7,
            primary: Pubkey::new_unique(),
            reviewer: Pubkey::new_unique(),
            backup: Pubkey::new_unique(),
            trade_close: now + 400,
            primary_deadline: now + 500,
            recovery_deadline: now + 600,
            name: "Release".into(),
        };
        let check = |args: &OpenArgs| Relay::new(args, now, sponsor, 255).is_ok();
        assert!(check(&valid()));

        let mut args = valid();
        args.trade_close = now + 300;
        assert!(!check(&args), "trading must close more than 300 seconds out");

        let mut args = valid();
        args.primary_deadline = args.trade_close;
        assert!(!check(&args));

        let mut args = valid();
        args.recovery_deadline = args.primary_deadline;
        assert!(!check(&args));

        let mut args = valid();
        args.recovery_deadline = now + 30 * 86_400 + 1;
        assert!(!check(&args));

        for role in 0..3 {
            let mut args = valid();
            match role {
                0 => args.backup = args.primary,
                1 => args.reviewer = args.primary,
                _ => args.backup = args.reviewer,
            }
            assert!(!check(&args), "roles must be distinct");
        }

        let mut args = valid();
        args.primary = Pubkey::default();
        assert!(!check(&args));

        let long = "x".repeat(65);
        for name in ["", "   ", long.as_str(), "bad\0name"] {
            let mut args = valid();
            args.name = name.into();
            assert!(!check(&args), "invalid name {name:?}");
        }
    }
}
