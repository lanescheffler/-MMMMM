import { Contract, JsonRpcProvider, getAddress } from "ethers";

const ABI = [
  "function eip712Domain() view returns (bytes1 fields, string name, string version, uint256 chainId, address verifyingContract, bytes32 salt, uint256[] extensions)",
  "function PROGRAM_START() view returns (uint256)",
  "function mintSigner() view returns (address)",
  "function currentWeek() view returns (bool open, uint256 week)",
  "function canMint(address account) view returns (bool)",
];

export interface MintChain {
  currentWeek(): Promise<{ open: boolean; week: bigint }>;
  canMint(account: string): Promise<boolean>;
}

export interface ContractInfo {
  name: string;
  version: string;
  chainId: bigint;
  verifyingContract: string;
  programStart: bigint;
  mintSigner: string;
}

export async function connectChain(rpcUrl: string, address: string): Promise<{ chain: MintChain; info: ContractInfo }> {
  const provider = new JsonRpcProvider(rpcUrl);
  const contract = new Contract(address, ABI, provider);

  const network = await provider.getNetwork();
  const [, name, version, chainId, verifyingContract] = await contract.eip712Domain();
  if (chainId !== network.chainId) {
    throw new Error(`Contract domain chainId ${chainId} does not match RPC chainId ${network.chainId}`);
  }

  const info: ContractInfo = {
    name,
    version,
    chainId,
    verifyingContract: getAddress(verifyingContract),
    programStart: await contract.PROGRAM_START(),
    mintSigner: getAddress(await contract.mintSigner()),
  };

  const chain: MintChain = {
    async currentWeek() {
      const [open, week] = await contract.currentWeek();
      return { open, week };
    },
    canMint: (account) => contract.canMint(account),
  };

  return { chain, info };
}

/** Re-reads mintSigner() so a rotation on-chain is detected without a restart. */
export async function readMintSigner(rpcUrl: string, address: string): Promise<string> {
  const contract = new Contract(address, ABI, new JsonRpcProvider(rpcUrl));
  return getAddress(await contract.mintSigner());
}
