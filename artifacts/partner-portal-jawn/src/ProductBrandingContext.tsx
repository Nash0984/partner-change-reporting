import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {api} from './api';

type ProductBrandingValue = {
  jawnWordmarkEnabled: boolean | null;
  productBrandingReady: boolean | null;
  loading: boolean;
  saving: boolean;
  error: string;
  refresh: () => Promise<void>;
  saveJawnWordmarkEnabled: (enabled: boolean) => Promise<void>;
};

const ProductBrandingContext = createContext<ProductBrandingValue | null>(null);

export function ProductBrandingProvider({children}: {children: ReactNode}) {
  const [jawnWordmarkEnabled, setJawnWordmarkEnabled] = useState<
    boolean | null
  >(null);
  const [productBrandingReady, setProductBrandingReady] = useState<
    boolean | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const requestController = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setLoading(true);
    try {
      const response = await api.productBranding(controller.signal);
      if (typeof response.jawnWordmarkEnabled !== 'boolean')
        throw new Error('The product branding setting was not returned.');
      setJawnWordmarkEnabled(response.jawnWordmarkEnabled);
      setProductBrandingReady(response.productBrandingReady === true);
      setError('');
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'Product branding could not be loaded.',
        );
      }
    } finally {
      if (requestController.current === controller) {
        requestController.current = null;
        setLoading(false);
      }
    }
  }, []);

  const saveJawnWordmarkEnabled = useCallback(async (enabled: boolean) => {
    requestController.current?.abort();
    requestController.current = null;
    setSaving(true);
    setError('');
    try {
      const response = await api.saveJawnWordmarkEnabled(enabled);
      setJawnWordmarkEnabled(response.jawnWordmarkEnabled);
      setProductBrandingReady(true);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'The JAWN product mark could not be saved.',
      );
      throw reason;
    } finally {
      setSaving(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      requestController.current?.abort();
    };
  }, [refresh]);

  return (
    <ProductBrandingContext.Provider
      value={{
        jawnWordmarkEnabled,
        productBrandingReady,
        loading,
        saving,
        error,
        refresh,
        saveJawnWordmarkEnabled,
      }}
    >
      {children}
    </ProductBrandingContext.Provider>
  );
}

export function useProductBranding() {
  const value = useContext(ProductBrandingContext);
  if (!value)
    throw new Error('useProductBranding needs a ProductBrandingProvider.');
  return value;
}
