import { z } from "zod";

export const SyllabusZodSchema = z.object({
  course: z.object({
    code: z.string().nullable(),
    name: z.string(),
    instructor: z.string().nullable(),
    term: z.string().nullable(),
    credits: z.number().nullable(),
  }),
  categories: z.array(
    z.object({
      name: z.string(),
      weight_percent: z.number(),
      drop_lowest: z.number().int(),
    })
  ),
  assignments: z.array(
    z.object({
      title: z.string(),
      category: z.string(),
      due_date: z.string().nullable(),
      points_possible: z.number().nullable(),
    })
  ),
  grading_scale: z.array(
    z.object({
      letter: z.string(),
      min_percent: z.number(),
    })
  ),
  notes: z.array(z.string()),
});

export type ParsedSyllabus = z.infer<typeof SyllabusZodSchema>;

export const SYLLABUS_JSON_SCHEMA = {
  name: "syllabus_extraction",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["course", "categories", "assignments", "grading_scale", "notes"],
    properties: {
      course: {
        type: "object",
        additionalProperties: false,
        required: ["code", "name", "instructor", "term", "credits"],
        properties: {
          code: { type: ["string", "null"] },
          name: { type: "string" },
          instructor: { type: ["string", "null"] },
          term: { type: ["string", "null"] },
          credits: { type: ["number", "null"] },
        },
      },
      categories: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "weight_percent", "drop_lowest"],
          properties: {
            name: { type: "string" },
            weight_percent: { type: "number" },
            drop_lowest: { type: "integer" },
          },
        },
      },
      assignments: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["title", "category", "due_date", "points_possible"],
          properties: {
            title: { type: "string" },
            category: { type: "string" },
            due_date: { type: ["string", "null"] },
            points_possible: { type: ["number", "null"] },
          },
        },
      },
      grading_scale: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["letter", "min_percent"],
          properties: {
            letter: { type: "string" },
            min_percent: { type: "number" },
          },
        },
      },
      notes: {
        type: "array",
        items: { type: "string" },
      },
    },
  },
} as const;
