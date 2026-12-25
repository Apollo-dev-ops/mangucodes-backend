/**
 * Miko Multi-Step Assistance
 *
 * Guides users through multi-step workflows using verified workflow definitions.
 * Only performs actions supported by verified capabilities.
 */

import { findWorkflow, searchWorkflows, WORKFLOW_DEFINITIONS } from "./knowledge/workflowDefinitions";

export type MultiStepPlan = {
  workflowId: string;
  name: string;
  steps: { order: number; title: string; description: string; route?: string }[];
  currentStep: number;
};

export function planWorkflow(query: string): MultiStepPlan | null {
  const results = searchWorkflows(query);
  const wf = results[0] ?? WORKFLOW_DEFINITIONS[0];
  if (!wf) return null;
  return {
    workflowId: wf.id,
    name: wf.name,
    steps: wf.steps.map((s) => ({ order: s.step, title: s.title, description: s.description, route: s.action })),
    currentStep: 1,
  };
}

export function advanceStep(plan: MultiStepPlan): MultiStepPlan {
  return { ...plan, currentStep: Math.min(plan.currentStep + 1, plan.steps.length) };
}

export function isComplete(plan: MultiStepPlan): boolean {
  return plan.currentStep >= plan.steps.length;
}
