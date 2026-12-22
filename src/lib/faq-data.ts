export type FaqCategoryId =
  | "getting-started"
  | "wallet-payouts"
  | "games-rules"
  | "provably-fair"
  | "security-kyc"
  | "referrals-support";

export type FaqCategory = {
  id: FaqCategoryId;
  label: string;
  tagline: string;
};

export type FaqItem = {
  id: string;
  category: FaqCategoryId;
  question: string;
  answer: string;
  bullets?: string[];
  action?: { label: string; href: string };
};

export const FAQ_CATEGORIES: readonly FaqCategory[] = [
  { id: "getting-started", label: "Getting Started", tagline: "How Escrow Arena works from signup to first duel" },
  { id: "wallet-payouts", label: "Wallet & Payouts", tagline: "Deposits, withdrawals, fees, and double-entry escrow" },
  { id: "games-rules", label: "Games & Timers", tagline: "All 10 symmetric 1v1 duels, Best of 1/3, and timeouts" },
  { id: "provably-fair", label: "Provably Fair", tagline: "Commit–reveal cryptography and independent proofs" },
  { id: "security-kyc", label: "Account, 2FA & KYC", tagline: "Profile editing, password recovery, 2FA, and ID verification" },
  { id: "referrals-support", label: "Referrals & Support", tagline: "Syndicate rewards and reaching a human admin" },
];

export const FAQ_ITEMS: readonly FaqItem[] = [
  {
    id: "what-is-escrow-arena",
    category: "getting-started",
    question: "What is Escrow Arena and how does peer-to-peer wagering work?",
    answer:
      "Escrow Arena is a 1v1 peer-to-peer wagering platform where you play head-to-head against real opponents—never against a house edge. When you open or join a table, both players' wagers are atomically locked in escrow on our append-only double-entry ledger until the match settles.",
    bullets: [
      "Both players lock the exact same stake before Round 1 begins.",
      "Every one of our 10 games is mathematically symmetric (50/50 equilibrium).",
      "The winner is credited automatically as soon as the final round reveals.",
    ],
    action: { label: "Browse Live Lobby", href: "/" },
  },
  {
    id: "try-free-before-depositing",
    category: "getting-started",
    question: "Can I practice the games for free before wagering real funds?",
    answer:
      "Yes! Open the Bot Demo Arena to try all 10 games (including Rock–Paper–Scissors, Coin Flip, David vs. Goliath, Bomb Wire Defusal, Shell Game, and Mystery Box) with zero risk and instant practice rounds.",
    action: { label: "Launch Bot Demo", href: "/arena" },
  },
  {
    id: "how-to-deposit",
    category: "wallet-payouts",
    question: "How do I deposit funds into my wallet?",
    answer:
      "Head to Wallet & Panel (/dashboard) and choose any enabled payment method (such as Zelle, Cash App, Venmo, USDC/USDT Crypto, or Bank Transfer). Send your transfer to the displayed account handle, then submit the exact dollar amount and your payment reference or transaction ID.",
    bullets: [
      "Your request appears immediately as PENDING in your dashboard.",
      "Once an administrator verifies receipt, your Available Balance is credited atomically via the ledger.",
      "Double-entry invariants guarantee every penny is accounted for.",
    ],
    action: { label: "Open Wallet & Panel", href: "/dashboard" },
  },
  {
    id: "how-to-withdraw",
    category: "wallet-payouts",
    question: "How do withdrawals work, and can I cancel a pending payout?",
    answer:
      "From Wallet & Panel (/dashboard), submit a Withdrawal Request with your preferred payout method and destination handle/address. Those funds are immediately reserved so they can't accidentally be wagered while queued for payout.",
    bullets: [
      "While a withdrawal is still PENDING, click Cancel & Refund anytime for an instant 100% refund back to your available balance.",
      "If an admin rejects a withdrawal (for example, due to a typo in the destination address), 100% of the amount is automatically refunded.",
      "Identity verification (KYC) is optional for withdrawals, though verified accounts get priority support.",
    ],
    action: { label: "Manage Withdrawals", href: "/dashboard" },
  },
  {
    id: "fees-and-rake",
    category: "wallet-payouts",
    question: "What are the platform fees / rake?",
    answer:
      "Escrow Arena charges a flat 5% platform rake on settled match pots. Cancelled tables, expired open tables, and voided matches have 0% rake and return 100% of locked escrow to each player.",
    bullets: [
      "Example: Two players each stake $20 ($40 total pot) → 5% rake ($2.00) → winner receives $38.00.",
      "Unjoined open tables can be cancelled anytime for a full instant refund.",
    ],
  },
  {
    id: "which-games-available",
    category: "games-rules",
    question: "What 1v1 games can I play?",
    answer:
      "Escrow Arena features 10 fast, 50/50 symmetric 1v1 party and mind games, each playable in Best of 1 (BO1) or Best of 3 (BO3) formats:",
    bullets: [
      "Mind & Bluffing: Rock · Paper · Scissors, RPS Lizard Spock, Morra (Odds & Evens), David vs. Goliath, Mind Read (Match vs. Dodge).",
      "Luck & Suspense: Coin Flip, Bullseye, 3-Cup Shell Game, Bomb Wire Defusal, and Mystery Box.",
    ],
    action: { label: "Play vs. Bot Demo", href: "/arena" },
  },
  {
    id: "disconnect-or-timeout",
    category: "games-rules",
    question: "What happens if my opponent stalls, disconnects, or leaves mid-match?",
    answer:
      "Every round enforces strict commit (30s) and reveal (30s) deadlines backed by an automated background worker so no table can ever get stuck holding your funds.",
    bullets: [
      "If you submitted your move and your opponent lets the timer expire, you win by forfeit and collect the pot.",
      "If neither player acts before the deadline, the match is voided and both players receive a 100% refund (0% rake).",
      "Open tables that aren't joined within 5 minutes auto-expire and refund the host automatically.",
    ],
  },
  {
    id: "provably-fair-explained",
    category: "provably-fair",
    question: "How do I know games aren't rigged or seen by my opponent?",
    answer:
      "Every match uses cryptographic commit–reveal and pre-committed server seeds so neither your opponent nor the server can peek or alter results after moves are locked.",
    bullets: [
      "Before Round 1 starts, the server publishes sha256(serverSeed) on the table.",
      "When you choose a move, your browser generates a 128-bit random nonce and sends only sha256(move:nonce:userId).",
      "Moves are revealed only after BOTH commitments are locked.",
      "After settlement, open the Fairness Record (/verify/<tableId>) to independently recompute every SHA-256 hash and seed-derived outcome.",
    ],
  },
  {
    id: "edit-profile-and-password",
    category: "security-kyc",
    question: "How do I edit my profile, change my email, or reset a forgotten password?",
    answer:
      "Open Account & Security (/account) to update your display name, player bio, country, avatar color or custom photo, email address, and password. You can also sign out all other active devices with one click.",
    bullets: [
      "Changing your email requires confirming your current password.",
      "Forgot your password? Click Forgot Password on the Sign In screen (/forgot-password) to receive a secure 30-minute reset link.",
      "Resetting your password automatically signs out all existing sessions for safety.",
    ],
    action: { label: "Open Account & Security", href: "/account" },
  },
  {
    id: "two-factor-auth",
    category: "security-kyc",
    question: "How does Two-Factor Authentication (2FA) protect my account—and what if I lose my phone?",
    answer:
      "Enabling 2FA in Account & Security (/account?tab=security) pairs your account with any standard TOTP authenticator app (Google Authenticator, Authy, 1Password, or Apple Passwords). Even if someone guesses your password, they cannot sign in without your rotating 6-digit code.",
    bullets: [
      "QR codes are generated 100% locally in your browser—your secret key is never sent to a third-party QR server.",
      "When you enable 2FA, you receive 8 single-use Backup Recovery Codes (XXXX-XXXX). Save or download them offline!",
      "If you ever lose your phone, sign in using a Backup Recovery Code so you never lose access to your account or wallet.",
    ],
    action: { label: "Set Up 2FA Now", href: "/account?tab=security" },
  },
  {
    id: "verify-identity-kyc",
    category: "security-kyc",
    question: "How does Verify Identity (KYC) work and is it required?",
    answer:
      "Identity Verification is optional for withdrawals, and earns your account a trusted Verified shield badge across the platform while making account recovery and high-value support requests faster.",
    bullets: [
      "Go to Account & Security → Verify Identity (/account?tab=verify).",
      "Submit your legal name, date of birth (18+), country, document type (Passport, Driver's License, or National ID), and a clear photo of your ID.",
      "For your privacy, only the last 4 characters of your document number are stored.",
      "An Escrow Arena administrator reviews your submission and updates your status to Verified (or leaves clear feedback if a clearer photo is needed).",
    ],
    action: { label: "Verify Your Identity", href: "/account?tab=verify" },
  },
  {
    id: "referrals-and-support",
    category: "referrals-support",
    question: "How do referrals work and how can I contact a human support admin?",
    answer:
      "Every player gets a personal referral link in the Syndicate Referral Hub (/referrals). Invite friends to earn qualification bounties, lifetime match commissions, and milestone jackpots credited directly to your wallet.",
    bullets: [
      "Need live help? Click the Support button in the bottom-left corner anytime to chat with our live assistant.",
      "Need manual review for a deposit, withdrawal, or account issue? Click Open Human Ticket inside the Support widget to message an admin at support@escrowarena.com directly.",
    ],
    action: { label: "Explore Referral Hub", href: "/referrals" },
  },
];
