/**
 * Miko Application Tools: Features
 */

import { z } from "zod";
import { findFeature, searchFeatures, featuresByCategory, FEATURE_CATALOGUE } from "../knowledge/featureCatalogue";
import type { ToolDefinition, ToolContext } from "./types";

export const featureTools: ToolDefinition[] = [
  {
    id: "feature_search",
    name: "Feature Search",
    description: "Search features by keyword or description",
    inputSchema: z.object({ query: z.string().min(1).max(200) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 30, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { query: string }) => {
      const features = searchFeatures(input.query);
      return features.map((f) => ({ id: f.id, name: f.name, category: f.category, description: f.description, route: f.route, access: f.access }));
    },
  },
  {
    id: "feature_lookup",
    name: "Feature Lookup",
    description: "Look up a specific feature by ID",
    inputSchema: z.object({ id: z.string().min(1).max(100) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 30, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { id: string }) => {
      const feature = findFeature(input.id);
      if (!feature) return { error: "Feature not found." };
      return { id: feature.id, name: feature.name, category: feature.category, description: feature.description, route: feature.route, access: feature.access, keywords: feature.keywords };
    },
  },
  {
    id: "features_by_category",
    name: "Features by Category",
    description: "List all features in a category",
    inputSchema: z.object({ category: z.string().min(1).max(50) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 20, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { category: string }) => {
      const features = featuresByCategory(input.category as any);
      return features.map((f) => ({ id: f.id, name: f.name, description: f.description, route: f.route, access: f.access }));
    },
  },
  {
    id: "list_all_features",
    name: "List All Features",
    description: "List all features in the catalogue",
    inputSchema: z.object({}),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 10, windowMs: 60000 },
    handler: async () => {
      return FEATURE_CATALOGUE.map((f) => ({ id: f.id, name: f.name, category: f.category, access: f.access }));
    },
  },
];