// Site settings. The page picks them by hostname: the production domain gets
// mainnet; everything else (test.humpdaytoken.online, localhost) gets Sepolia.
(() => {
  const PRODUCTION_HOSTS = ["humpdaytoken.online", "www.humpdaytoken.online"];

  const mainnet = {
    chainId: 1,
    chainName: "Ethereum",
    // Public read-only RPC, used to show the mint status before a wallet connects.
    rpcUrl: "https://ethereum-rpc.publicnode.com",
    // deployments/mainnet/MikeMikeMikeMikeMikesTokenV2.json
    contractAddress: "0xF285B3F52f8930A06354653993Aa1663713db23B",
    explorerUrl: "https://etherscan.io",
    signerUrl: "https://signer.humpdaytoken.online",
    // Cloudflare Turnstile site key (public) for humpdaytoken.online. The matching
    // secret lives only in the production signer service.
    turnstileSiteKey: "0x4AAAAAAHCE9cXu8E9qjQIM",
    // Newsletter signup form endpoint. Empty = the form says the newsletter isn't open yet.
    newsletterUrl: "",
  };

  const sepolia = {
    chainId: 11155111,
    chainName: "Sepolia",
    rpcUrl: "https://sepolia.drpc.org",
    // deployments/sepolia/MikeMikeMikeMikeMikesTokenV2.json
    contractAddress: "0x2AddeFd50c3E54bAE903f5ac37B45e01Cdb9C9a8",
    explorerUrl: "https://sepolia.etherscan.io",
    signerUrl: "https://signer-test.humpdaytoken.online",
    // Cloudflare's always-pass test key, matching the test signer's test secret.
    turnstileSiteKey: "1x00000000000000000000AA",
    newsletterUrl: "",
  };

  window.MMMMM_CONFIG = PRODUCTION_HOSTS.includes(location.hostname) ? mainnet : sepolia;
})();
