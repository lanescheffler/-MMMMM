// Site settings. Edit these when you move from Sepolia to mainnet.
window.MMMMM_CONFIG = {
  // 1 = Ethereum mainnet, 11155111 = Sepolia
  chainId: 11155111,
  chainName: "Sepolia",
  // Public read-only RPC, used to show the mint status before a wallet connects.
  rpcUrl: "https://sepolia.drpc.org",
  // The V2 token (deployments/<network>/MikeMikeMikeMikeMikesTokenV2.json)
  contractAddress: "0x2AddeFd50c3E54bAE903f5ac37B45e01Cdb9C9a8",
  explorerUrl: "https://sepolia.etherscan.io",
  // Where the signer service runs, e.g. https://signer.yourdomain.com
  signerUrl: "https://signer-test.humpdaytoken.online",
  // Cloudflare Turnstile site key (public). This is Cloudflare's always-pass test key:
  // replace it with your real site key, and give the signer service the matching secret.
  turnstileSiteKey: "1x00000000000000000000AA",
  // Newsletter signup form endpoint (e.g. a Buttondown, Mailchimp or Formspree form URL).
  // Empty = the form says the newsletter isn't open yet.
  newsletterUrl: "",
};
