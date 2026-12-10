import { z } from "zod";

const statusSchema = z.enum(["complete", "on_track", "at_risk", "stopped"]);

const shortText = z.string().trim().max(200);
const longText = z.string().trim().max(8000);

export const methodSchema = z.object({
  id: z.string().min(1).max(64),
  status: statusSchema,
  description: longText,
  owner: shortText,
  timing: shortText,
  timingAlert: z.boolean().optional(),
  controlItem: shortText.optional(),
  supportingMembers: z.string().trim().max(500).optional(),
  signOffs: z.string().trim().max(500).optional(),
});


export const nextActionSchema = z.object({
  id: z.string().min(1).max(64),
  description: longText,
  owner: shortText,
  due: shortText,
  status: statusSchema.default("on_track"),
  timingAlert: z.boolean().optional(),
});

export const kpiSchema = z.object({
  id: z.string().min(1).max(64),
  name: shortText,
  unit: z.string().trim().max(60),
  mode: z.enum(["data", "image"]),
  imageUrl: z.string().trim().max(2048).optional(),
  series: z
    .array(
      z.object({
        period: z.string().trim().max(60),
        actual: z.number().finite().nullable(),
        goal: z.number().finite().nullable(),
      }),
    )
    .max(200),
});

/** Fields an initiative owner may change from the editor. */
export const initiativeUpdateSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  /** Optimistic-concurrency token: the updated_at the client last read. */
  expectedUpdatedAt: z.string().trim().min(1).max(64),
  /** Admin-only change; enforced server-side in saveInitiative. */
  subgroup: z.string().trim().max(120),
  title: z.string().trim().min(1).max(300),
  leader: shortText,
  overallStatus: statusSchema,
  background: longText,
  goal: longText,
  currentResults: longText,
  methods: z.array(methodSchema).max(50),
  nextActions: z.array(nextActionSchema).max(50),
  kpis: z.array(kpiSchema).max(10),
  updatedBy: shortText,
});

export type InitiativeUpdate = z.infer<typeof initiativeUpdateSchema>;

/** One reviewed intake draft, ready to become a new initiative. */
export const initiativeCreateItemSchema = z.object({
  category: z.enum(["safety", "people", "customers", "improvement", "philanthropy"]),
  subgroup: z.string().trim().max(120).default(""),
  title: z.string().trim().min(1).max(300),
  leader: shortText.default(""),
  overallStatus: statusSchema.default("on_track"),
  background: longText.default(""),
  goal: longText.default(""),
  currentResults: longText.default(""),
  methods: z.array(methodSchema).max(50).default([]),
  nextActions: z.array(nextActionSchema).max(50).default([]),
});

export const initiativeCreateSchema = z.object({
  initiatives: z.array(initiativeCreateItemSchema).min(1).max(20),
  updatedBy: shortText.default(""),
});

export type InitiativeCreate = z.infer<typeof initiativeCreateSchema>;

