import type { Prisma, PrismaClient } from "@prisma/client";

export const PO_APPROVAL_WORKFLOW_CODE = "PO_APPROVAL";
export const PO_APPROVAL_WORKFLOW_VERSION = 1;

type WorkflowSeedInput = {
  companyId: string;
  createdBy: string;
};

type WorkflowStepSeed = {
  order: number;
  type: "APPROVE" | "NOTIFY" | "CONDITION" | "ACTION" | "PARALLEL_GROUP";
  name: string;
  assignment: Prisma.InputJsonValue;
  condition?: Prisma.InputJsonValue;
  parallelGroup?: string;
  quorumType?: "ALL" | "ANY" | "MAJORITY" | "PERCENT";
  quorumValue?: number;
  timeoutHours?: number;
  escalateTo?: Prisma.InputJsonValue;
  actions?: Prisma.InputJsonValue;
};

const PO_APPROVAL_STEPS: WorkflowStepSeed[] = [
  {
    order: 1,
    type: "APPROVE",
    name: "Buyer manager review",
    assignment: { dynamic: "manager_of(submitter)" },
    timeoutHours: 24,
    escalateTo: { roleId: "PROC_MANAGER_ROLE_ID" },
  },
  {
    order: 2,
    type: "CONDITION",
    name: "Skip manager approval below threshold",
    assignment: { system: "workflow" },
    condition: { field: "amount", op: "<", value: 50000 },
  },
  {
    order: 3,
    type: "APPROVE",
    name: "Procurement manager",
    assignment: { roleId: "PROC_MANAGER_ROLE_ID" },
    timeoutHours: 48,
    escalateTo: { roleId: "CFO_ROLE_ID" },
  },
  {
    order: 4,
    type: "CONDITION",
    name: "Require CFO sign-off for high-value PO",
    assignment: { system: "workflow" },
    condition: { field: "amount", op: ">=", value: 500000 },
  },
  {
    order: 5,
    type: "APPROVE",
    name: "CFO sign-off",
    assignment: { roleId: "CFO_ROLE_ID" },
    timeoutHours: 72,
  },
  {
    order: 6,
    type: "ACTION",
    name: "Post approval hooks",
    assignment: { system: "workflow" },
    actions: ["Email.sendPO", "GL.postCommitment", "Notification.notifyBuyer"],
  },
];

export function buildPoApprovalWorkflowSeed(input: WorkflowSeedInput) {
  const definitionData = {
    companyId: input.companyId,
    code: PO_APPROVAL_WORKFLOW_CODE,
    name: "Purchase Order Approval",
    description: "Three-level purchase order approval workflow seeded for WU-202.",
    version: PO_APPROVAL_WORKFLOW_VERSION,
    isActive: true,
    triggerEvent: "PO.submitted",
    variables: { amount: "number", currency: "string", category: "string" },
    timeoutHours: 120,
    onTimeout: "ESCALATE" as const,
    createdBy: input.createdBy,
  };

  return {
    definition: {
      where: {
        companyId_code_version: {
          companyId: input.companyId,
          code: PO_APPROVAL_WORKFLOW_CODE,
          version: PO_APPROVAL_WORKFLOW_VERSION,
        },
      },
      update: definitionData,
      create: definitionData,
    },
    steps: PO_APPROVAL_STEPS,
  };
}

export async function seedPoApprovalWorkflow(
  client: Pick<PrismaClient, "workflowDefinition" | "workflowStep">,
  input: WorkflowSeedInput,
) {
  const seed = buildPoApprovalWorkflowSeed(input);
  const definition = await client.workflowDefinition.upsert(seed.definition);

  for (const step of seed.steps) {
    const data = {
      order: step.order,
      type: step.type,
      name: step.name,
      assignment: step.assignment,
      condition: step.condition,
      parallelGroup: step.parallelGroup,
      quorumType: step.quorumType,
      quorumValue: step.quorumValue,
      timeoutHours: step.timeoutHours,
      escalateTo: step.escalateTo,
      actions: step.actions,
    };
    const updated = await client.workflowStep.updateMany({
      where: { workflowId: definition.id, order: step.order },
      data,
    });
    if (updated.count === 0) {
      await client.workflowStep.create({
        data: {
          workflowId: definition.id,
          ...data,
        },
      });
    }
  }

  return {
    workflowId: definition.id,
    stepCount: seed.steps.length,
  };
}
