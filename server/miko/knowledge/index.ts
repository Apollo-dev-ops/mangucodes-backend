/**
 * Miko Application Knowledge Layer
 *
 * Unified access to all verified application knowledge.
 * Miko must use this module as the single source of truth for
 * navigation, features, workflows, capabilities, and permissions.
 */

export { NAVIGATION_REGISTRY, findRoute, searchNavigation, routesByAccess, routesByTab } from "./navigationRegistry";
export { FEATURE_CATALOGUE, findFeature, searchFeatures, featuresByCategory } from "./featureCatalogue";
export { WORKFLOW_DEFINITIONS, findWorkflow, searchWorkflows } from "./workflowDefinitions";
export { CAPABILITY_REGISTRY, findCapability, capabilitiesByClass, userCapabilities, adminCapabilities } from "./capabilityRegistry";
export { PERMISSION_REQUIREMENTS, canAccessFeature, accessibleFeatures } from "./permissionRequirements";

import { NAVIGATION_REGISTRY } from "./navigationRegistry";
import { FEATURE_CATALOGUE } from "./featureCatalogue";
import { WORKFLOW_DEFINITIONS } from "./workflowDefinitions";
import { CAPABILITY_REGISTRY } from "./capabilityRegistry";
import { PERMISSION_REQUIREMENTS } from "./permissionRequirements";

/**
 * Summary statistics for the knowledge layer.
 */
export function knowledgeStats() {
  return {
    routes: NAVIGATION_REGISTRY.length,
    features: FEATURE_CATALOGUE.length,
    workflows: WORKFLOW_DEFINITIONS.length,
    capabilities: CAPABILITY_REGISTRY.length,
    permissions: PERMISSION_REQUIREMENTS.length,
  };
}

/**
 * Search across all knowledge types.
 */
export function searchKnowledge(query: string): {
  routes: typeof NAVIGATION_REGISTRY;
  features: typeof FEATURE_CATALOGUE;
  workflows: typeof WORKFLOW_DEFINITIONS;
} {
  const q = query.toLowerCase().trim();
  return {
    routes: NAVIGATION_REGISTRY.filter(
      (r) => r.label.toLowerCase().includes(q) || r.description.toLowerCase().includes(q) || r.keywords.some((k) => k.includes(q)),
    ),
    features: FEATURE_CATALOGUE.filter(
      (f) => f.name.toLowerCase().includes(q) || f.description.toLowerCase().includes(q) || f.keywords.some((k) => k.includes(q)),
    ),
    workflows: WORKFLOW_DEFINITIONS.filter(
      (w) => w.name.toLowerCase().includes(q) || w.description.toLowerCase().includes(q) || w.keywords.some((k) => k.includes(q)),
    ),
  };
}