/**
 * Administration Monitoring
 *
 * Role-restricted operational controls. Uses actual backend measurements.
 */

import { getGlobalState } from "../governor/globalGovernor";
import { checkAllProviders } from "../providerManager";

export type MonitoringSnapshot = {
  timestamp: string;
  global: Awaited<ReturnType<typeof getGlobalState>>;
  providers: Awaited<ReturnType<typeof checkAllProviders>>;
};

export async function getMonitoringSnapshot(): Promise<MonitoringSnapshot> {
  return {
    timestamp: new Date().toISOString(),
    global: await getGlobalState(),
    providers: await checkAllProviders(),
  };
}