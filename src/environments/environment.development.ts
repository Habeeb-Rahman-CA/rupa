export const environment = {
  production: false,
  appUrl: 'http://localhost:4200',
  /** Speech-to-text (voice input) is released as beta — usable but not complete.
   *  Set to false to hide the voice button entirely. */
  sttBeta: true,
  /** Generated from `.env` by `scripts/gen-ai-env.mjs` during `npm start`. */
  aiEnvUrl: '/ai-env.json' as string | null,
  supabase: {
    url: 'https://kulwhzrhmpcdgwgamjzx.supabase.co',
    anonKey: 'sb_publishable_uHLSkc60rj86J-27EqoVpg_Ic1jPzpw',
  },
  /** VAPID public key — safe in the client. The private key lives only in the
   *  push-notifications Edge Function secret (see .env / SETUP.md). */
  vapidPublicKey:
    'BIDYpJCMq_gAxRxbn9JrRe6OL_nUoW9IHCruhZ8Ft1X3Tm2JFUgz1ILrLEloqEOl97V_oiIXlh2z0GfgQ_PcWMU',
};
