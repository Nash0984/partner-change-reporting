// The agency and its programs, loaded once for a page frame and everything inside it.
import {createContext, useContext, useEffect} from 'react';
import {api, type EligibilityCatalogResponse} from './api';
import {DEFAULT_PRODUCT_NAME} from './brand';
import {useAgencyTheme} from './agencyTheme';
import {useRemote} from './useRemote';

type Catalog = {
  data: EligibilityCatalogResponse | null;
  error: string;
  loading: boolean;
  reload: () => void;
};

export const CatalogContext = createContext<Catalog | null>(null);

/** Loads the catalog and paints the page in the agency's colors. For a page frame. */
export function useLoadedCatalog(): Catalog {
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  useAgencyTheme(catalog.data?.instanceScope?.themeId);
  return catalog;
}

export function useCatalog(): Catalog {
  const catalog = useContext(CatalogContext);
  if (!catalog) throw new Error('useCatalog needs a page frame around it.');
  return catalog;
}

/** Sets the browser title: the page first, then who runs the service. */
export function usePageTitle(title: string) {
  const agency =
    useContext(CatalogContext)?.data?.instanceScope?.agencyName ||
    DEFAULT_PRODUCT_NAME;
  useEffect(() => {
    document.title = `${title} | ${agency}`;
  }, [title, agency]);
}
