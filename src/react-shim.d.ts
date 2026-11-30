declare module "react" {
  export const createElement: (...args: unknown[]) => unknown;
  export const useEffect: (effect: () => void | (() => void), deps?: unknown[]) => void;
  export const useMemo: <T>(factory: () => T, deps: unknown[]) => T;
  export const useState: <T>(initial: T) => [T, (next: T | ((current: T) => T)) => void];
}
declare module "react-dom/client" { export function createRoot(element: Element): { render(value: unknown): void }; }
declare module "wxt" { export function defineConfig<T>(config: T): T; }
