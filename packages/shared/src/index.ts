import { z } from "zod";

export const quadrantSchema = z.enum(["do", "schedule", "delegate", "eliminate"]);
export type Quadrant = z.infer<typeof quadrantSchema>;
