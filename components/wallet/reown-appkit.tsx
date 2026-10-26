"use client";

/**
 * NOWWW Base wallet connection for Uniswap Wallet and other EIP-155 wallets.
 * Reown handles WalletConnect v2 mobile deep links and desktop QR. It does not
 * settle x402 transfers; the verified NOWWW server remains the payment authority.
 */
import { createAppKit, useAppKit, useAppKitAccount, useAppKitProvider } from "@reown/appkit/react";
import { EthersAdapter } from "@reown/appkit-adapter-ethers";
import { base } from "@reown/appkit/networks";

export type NowwwWalletProvider = {
  request(input: { method: string; params?: unknown[] }): Promise<unknown>;
};

const projectId = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID?.trim() || "";
export const appKitEnabled = /^[0-9a-f]{32}$/i.test(projectId);

// No dummy ID: incomplete dashboard setup must fail closed, not open a modal
// that cannot actually connect an application to Uniswap Wallet.
if (appKitEnabled) {
  createAppKit({
    adapters: [new EthersAdapter()],
    networks: [base],
    defaultNetwork: base,
    projectId,
    metadata: {
      name: "nowww",
      description: "NOWWW secure Base wallet connection",
      url: process.env.NEXT_PUBLIC_APP_URL || "https://nowww.co.za",
      icons: ["https://nowww.co.za/nowww-logo.png"],
    },
    features: { analytics: false },
  });
}

/** Call this only inside a component rendered when appKitEnabled is true. */
export function useNowwwWallet() {
  const { open } = useAppKit();
  const { walletProvider } = useAppKitProvider<NowwwWalletProvider>("eip155");
  const { address, isConnected } = useAppKitAccount({ namespace: "eip155" });
  return {
    walletProvider: walletProvider || undefined,
    connectedAddress: address,
    isConnected,
    openConnect: () => open({ view: "Connect", namespace: "eip155" }),
  };
}
