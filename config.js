/* Graduate site configuration.
 *
 * Demo mode (default): programId is null, so the site runs a simulation.
 * Live mode: set programId and api to the values printed by deploy/go-live.sh
 * on your VM, commit, and redeploy. The site then reads real curves from
 * Solana, signs with the visitor's wallet, and talks to your worker.
 */
window.GRADUATE_CONFIG = {
  network: 'devnet',                       // Solana cluster name, used for explorer links
  rpc: 'https://api.devnet.solana.com',    // Solana JSON-RPC endpoint
  programId: null,                         // e.g. '9xQe...'; null keeps demo mode
  api: null,                               // worker API, e.g. 'https://graduate.203-0-113-7.sslip.io'
  gradSol: 2,                              // graduation threshold for new launches (SOL)
};
