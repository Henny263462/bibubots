import type { BibuDesktop } from "@bibubots/shared";

declare global {
  interface Window {
    bibuDesktop?: BibuDesktop;
  }
}

export {};
