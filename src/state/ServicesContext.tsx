/**
 * Clockie m2 — Composition Root & React Services Context
 *
 * Purpose:
 * - Wires concrete infrastructure service instances once in createAppServices() and injects them via React Context.
 * - Ensures all services are cleanly disposed when the provider unmounts.
 */

import {createContext, useContext, useEffect, useState, type ReactNode} from 'react';
import {DeployScriptService, type IDeployScriptService} from '../services/DeployScriptService';
import {
  ExtensionArchiveService,
  type IExtensionArchiveService,
} from '../services/ExtensionArchiveService';

export interface AppServices {
  archiveService: IExtensionArchiveService;
  deployScriptService: IDeployScriptService;
}

/**
 * Single composition root factory for the Downloader SPA.
 */
export function createAppServices(): AppServices {
  return {
    archiveService: new ExtensionArchiveService(),
    deployScriptService: new DeployScriptService(),
  };
}

const ServicesContext = createContext<AppServices | null>(null);

export function ServicesProvider({
  children,
  servicesOverride,
}: {
  children: ReactNode;
  servicesOverride?: AppServices;
}) {
  const [services] = useState<AppServices>(() => servicesOverride ?? createAppServices());

  useEffect(() => {
    return () => {
      if (!servicesOverride) {
        services.archiveService.dispose();
        services.deployScriptService.dispose();
      }
    };
  }, [services, servicesOverride]);

  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useAppServices(): AppServices {
  const ctx = useContext(ServicesContext);
  if (!ctx) {
    throw new Error('useAppServices must be used inside a ServicesProvider.');
  }
  return ctx;
}
