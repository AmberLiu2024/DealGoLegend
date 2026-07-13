import { z } from "zod";
import { MAX_OFFER_CENTS } from "./index.js";

export const roleSchema = z.enum(["contestant", "banker"]);
export const gameModeSchema = z.enum(["SINGLE_PLAYER", "TWO_PLAYER"]);
export const bankerDifficultySchema = z.enum(["easy", "normal", "hard", "ruthless"]);
export const bankerPersonalitySchema = z.enum(["rational", "showman", "adaptive"]);

export const nicknameSchema = z
  .string()
  .trim()
  .min(1, "请输入昵称")
  .max(24, "昵称最多 24 个字符");

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-KM-NP-Z2-9]{6}$/, "房间码格式无效");

export const actionIdSchema = z.string().min(8).max(80);

export const roomRulesSchema = z
  .object({
    prizeValues: z.array(z.number().int().min(0).max(MAX_OFFER_CENTS)).min(6).max(50),
    casesPerRound: z.array(z.number().int().positive()).min(1).max(48),
    negotiationLimit: z.number().int().min(0).max(5),
    autoSwapRoles: z.boolean()
  })
  .superRefine((rules, context) => {
    if (new Set(rules.prizeValues).size !== rules.prizeValues.length) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["prizeValues"], message: "箱子金额不能重复" });
    }
    const totalOpened = rules.casesPerRound.reduce((sum, count) => sum + count, 0);
    if (totalOpened > rules.prizeValues.length - 2) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["casesPerRound"], message: "每轮开箱总数必须至少保留两个箱子" });
    }
  });

export const createRoomSchema = z.object({
  nickname: nicknameSchema,
  preferredRole: roleSchema.optional(),
  mode: gameModeSchema.default("TWO_PLAYER"),
  bankerDifficulty: bankerDifficultySchema.default("normal"),
  bankerPersonality: bankerPersonalitySchema.default("showman"),
  targetScoreDiff: z.number().int().positive().max(MAX_OFFER_CENTS).optional(),
  rules: roomRulesSchema.optional()
});

export const joinRoomSchema = z.object({
  roomCode: roomCodeSchema,
  nickname: nicknameSchema,
  token: z.string().min(20).optional(),
  preferredRole: roleSchema.optional()
});

export const reconnectSchema = z.object({
  roomCode: roomCodeSchema,
  playerId: z.string().min(8),
  token: z.string().min(20)
});

export const roleSelectSchema = z.object({
  actionId: actionIdSchema,
  role: roleSchema
});

export const readySchema = z.object({
  actionId: actionIdSchema,
  ready: z.boolean()
});

export const actionSchema = z.object({
  actionId: actionIdSchema
});

export const caseActionSchema = z.object({
  actionId: actionIdSchema,
  caseNumber: z.number().int().min(1).max(99)
});

export const offerSchema = z.object({
  actionId: actionIdSchema,
  amount: z
    .number()
    .int()
    .min(0, "报价不能为负数")
    .max(MAX_OFFER_CENTS, "报价超过系统上限")
});

export const negotiationRequestSchema = offerSchema;

export const negotiationResponseSchema = z.object({
  actionId: actionIdSchema,
  accepted: z.boolean()
});

export const rematchSchema = z.object({
  actionId: actionIdSchema,
  mode: z.enum(["keep", "swap", "random"])
});

export type CreateRoomInput = z.infer<typeof createRoomSchema>;
export type JoinRoomInput = z.infer<typeof joinRoomSchema>;
export type ReconnectInput = z.infer<typeof reconnectSchema>;
export type RoleSelectInput = z.infer<typeof roleSelectSchema>;
export type ReadyInput = z.infer<typeof readySchema>;
export type ActionInput = z.infer<typeof actionSchema>;
export type CaseActionInput = z.infer<typeof caseActionSchema>;
export type OfferInput = z.infer<typeof offerSchema>;
export type NegotiationRequestInput = z.infer<typeof negotiationRequestSchema>;
export type NegotiationResponseInput = z.infer<typeof negotiationResponseSchema>;
export type RematchInput = z.infer<typeof rematchSchema>;
