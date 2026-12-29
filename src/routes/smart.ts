import crypto from 'crypto';
import express, { type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  attendanceLogs,
  departments,
  organizations,
  people,
  semanticEmbeddings,
} from '../db/schema.ts';
import { requireAuth, requireRoles, type AuthRequest } from '../middleware/auth.ts';
import { isTeacherOrSupervisorRole } from '../lib/rbac.ts';
import { cosineSimilarity } from '../lib/geo.ts';
import { createRateLimiter } from '../lib/security.ts';

const router = express.Router();

const aiRateLimiter = createRateLimiter({ name: 'smart-ai', windowMs: 60 * 1000, max: 30 });

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function resolveOrgId(req: AuthRequest): number {
  const qOrg = Number.parseInt(String(req.query.orgId ?? req.body?.organizationId ?? ''), 10);
  if (req.appUser?.role === 'super_admin' && Number.isFinite(qOrg) && qOrg > 0) {
    return qOrg;
  }
  return req.appUser?.organizationId ?? 1;
}

function hashText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);
}

function extractEmbeddingVector(response: {
  embedding?: { values?: number[] };
  embeddings?: Array<{ values?: number[] }>;
}): number[] | null {
  const values = response.embeddings?.[0]?.values ?? response.embedding?.values;
  return Array.isArray(values) && values.length > 0 ? values : null;
}

async function getCachedOrComputeEmbeddings(params: {
  ai: GoogleGenAI;
  organizationId: number;
  entityType: 'person' | 'attendance';
  items: Array<{ id: number; text: string }>;
}): Promise<Map<number, number[]>> {
  const result = new Map<number, number[]>();
  if (params.items.length === 0) return result;

  const ids = params.items.map((i) => i.id);
  const cachedRows = await db
    .select()
    .from(semanticEmbeddings)
    .where(
      and(
        eq(semanticEmbeddings.organizationId, params.organizationId),
        eq(semanticEmbeddings.entityType, params.entityType),
        inArray(semanticEmbeddings.entityId, ids),
      ),
    );

  const cachedByEntity = new Map(cachedRows.map((r) => [r.entityId, r]));
  const toEmbed: Array<{ id: number; text: string; contentHash: string }> = [];

  for (const item of params.items) {
    const contentHash = hashText(item.text);
    const hit = cachedByEntity.get(item.id);
    if (hit && hit.contentHash === contentHash) {
      try {
        const vec = JSON.parse(hit.embeddingJson) as number[];
        if (Array.isArray(vec) && vec.length > 0) {
          result.set(item.id, vec);
          continue;
        }
      } catch {
        // Recompute corrupted cache entry
      }
    }
    toEmbed.push({ id: item.id, text: item.text, contentHash });
  }

  // Batch embed missing/stale entries (bounded concurrency for fast response)
  const batchSize = 10;
  for (let i = 0; i < toEmbed.length; i += batchSize) {
    const slice = toEmbed.slice(i, i + batchSize);
    const settled = await Promise.all(
      slice.map(async (item) => {
        const embRes = await params.ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: [item.text],
        });
        const vec = extractEmbeddingVector(embRes);
        return { item, vec };
      }),
    );

    for (const { item, vec } of settled) {
      if (!vec) continue;
      result.set(item.id, vec);
      await db
        .insert(semanticEmbeddings)
        .values({
          organizationId: params.organizationId,
          entityType: params.entityType,
          entityId: item.id,
          contentHash: item.contentHash,
          embeddingJson: JSON.stringify(vec),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            semanticEmbeddings.organizationId,
            semanticEmbeddings.entityType,
            semanticEmbeddings.entityId,
          ],
          set: {
            contentHash: item.contentHash,
            embeddingJson: JSON.stringify(vec),
            updatedAt: new Date(),
          },
        });
    }
  }

  return result;
}

function handleSmartError(res: Response, err: unknown, fallback: string) {
  console.error(fallback, err);
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid request parameters.' });
    return;
  }
  const message = err instanceof Error ? err.message : fallback;
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
    res.status(502).json({
      error: 'Unable to authenticate with the configured search service. Please verify your API key in Settings > Secrets.',
    });
    return;
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    res.status(429).json({
      error: 'Search quota reached. Please wait a moment and try again.',
    });
    return;
  }
  res.status(500).json({ error: fallback });
}

const peopleSearchSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  query: z.string().trim().min(2).max(240),
  personType: z.enum(['all', 'student', 'employee']).optional(),
  status: z.enum(['all', 'active', 'inactive', 'archived']).optional(),
  departmentId: z.number().int().positive().optional().nullable(),
  limit: z.number().int().min(1).max(100).optional(),
});

// Semantic search across People Directory using gemini-embedding-2 cosine similarity
router.post('/api/smart-search/people', requireAuth, aiRateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Smart semantic search requires a configured GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const data = peopleSearchSchema.parse(req.body);
    const orgId = resolveOrgId(req);
    const scopedDeptId =
      isTeacherOrSupervisorRole(req.appUser!.role) && req.appUser!.assignedDepartmentId
        ? req.appUser!.assignedDepartmentId
        : data.departmentId ?? null;

    const rows = await db
      .select({
        person: people,
        departmentName: departments.name,
      })
      .from(people)
      .leftJoin(departments, eq(people.departmentId, departments.id))
      .where(eq(people.organizationId, orgId));

    const candidates = rows
      .filter(({ person }) => {
        if (data.personType && data.personType !== 'all' && person.personType !== data.personType) return false;
        if (data.status && data.status !== 'all' && person.status !== data.status) return false;
        if (scopedDeptId && person.departmentId !== scopedDeptId) return false;
        return true;
      })
      .slice(0, 120);

    if (candidates.length === 0) {
      res.json({ matches: [], model: 'gemini-embedding-2', query: data.query });
      return;
    }

    const items = candidates.map(({ person, departmentName }) => ({
      id: person.id,
      text: [
        person.fullName,
        person.personCode,
        person.personType,
        person.status,
        departmentName ? `Department/Class: ${departmentName}` : '',
        person.classOrGrade ? `Class/Grade: ${person.classOrGrade}` : '',
        person.jobTitle ? `Role: ${person.jobTitle}` : '',
        person.supervisorName ? `Supervisor: ${person.supervisorName}` : '',
        person.guardianName ? `Guardian: ${person.guardianName}` : '',
        person.email ? `Email: ${person.email}` : '',
        person.notes ? `Notes: ${person.notes}` : '',
      ]
        .filter(Boolean)
        .join('. '),
    }));

    const [queryEmbRes, docEmbeddings] = await Promise.all([
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: [data.query],
      }),
      getCachedOrComputeEmbeddings({
        ai,
        organizationId: orgId,
        entityType: 'person',
        items,
      }),
    ]);

    const queryVec = extractEmbeddingVector(queryEmbRes);
    if (!queryVec) {
      res.status(502).json({ error: 'Could not generate search embedding.' });
      return;
    }

    const ranked = candidates
      .map(({ person }) => {
        const vec = docEmbeddings.get(person.id);
        const score = vec ? cosineSimilarity(queryVec, vec) : 0;
        return { id: person.id, score: Math.round(score * 1000) / 1000 };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, data.limit ?? 30);

    res.json({
      matches: ranked,
      model: 'gemini-embedding-2',
      query: data.query,
    });
  } catch (err) {
    handleSmartError(res, err, 'Semantic directory search failed.');
  }
});

const attendanceSearchSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  query: z.string().trim().min(2).max(240),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  departmentId: z.number().int().positive().optional().nullable(),
  personType: z.enum(['all', 'student', 'employee']).optional(),
  status: z.string().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

// Semantic search across Attendance Records using gemini-embedding-2 cosine similarity
router.post('/api/smart-search/attendance', requireAuth, aiRateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Smart semantic search requires a configured GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const data = attendanceSearchSchema.parse(req.body);
    const orgId = resolveOrgId(req);
    const conditions = [eq(attendanceLogs.organizationId, orgId)];
    if (data.startDate) conditions.push(gte(attendanceLogs.date, data.startDate));
    if (data.endDate) conditions.push(lte(attendanceLogs.date, data.endDate));
    if (data.status && data.status !== 'all') conditions.push(eq(attendanceLogs.status, data.status));

    const scopedDeptId =
      isTeacherOrSupervisorRole(req.appUser!.role) && req.appUser!.assignedDepartmentId
        ? req.appUser!.assignedDepartmentId
        : data.departmentId ?? null;

    const rows = await db
      .select({
        log: attendanceLogs,
        fullName: people.fullName,
        personCode: people.personCode,
        personType: people.personType,
        departmentId: people.departmentId,
        departmentName: departments.name,
        classOrGrade: people.classOrGrade,
        jobTitle: people.jobTitle,
      })
      .from(attendanceLogs)
      .innerJoin(people, eq(attendanceLogs.personId, people.id))
      .leftJoin(departments, eq(people.departmentId, departments.id))
      .where(and(...conditions))
      .orderBy(desc(attendanceLogs.date), desc(attendanceLogs.clockInAt))
      .limit(150);

    const candidates = rows.filter((r) => {
      if (scopedDeptId && r.departmentId !== scopedDeptId) return false;
      if (data.personType && data.personType !== 'all' && r.personType !== data.personType) return false;
      return true;
    });

    if (candidates.length === 0) {
      res.json({ matches: [], model: 'gemini-embedding-2', query: data.query });
      return;
    }

    const items = candidates.map((r) => ({
      id: r.log.id,
      text: [
        r.fullName,
        r.personCode,
        r.personType,
        r.departmentName ?? '',
        r.classOrGrade ?? '',
        r.jobTitle ?? '',
        `Date: ${r.log.date}`,
        `Status: ${r.log.status.replace('_', ' ')}`,
        r.log.lateMinutes > 0 ? `Late by ${r.log.lateMinutes} minutes` : '',
        r.log.earlyMinutes > 0 ? `Early departure by ${r.log.earlyMinutes} minutes` : '',
        r.log.isOutOfZone
          ? `Out of campus zone (${r.log.distanceFromCampusMeters ?? 'unknown'} meters away)`
          : 'Within campus zone',
        `Source: ${r.log.source.replace('_', ' ')}`,
        r.log.notes ? `Notes: ${r.log.notes}` : '',
      ]
        .filter(Boolean)
        .join('. '),
    }));

    const [queryEmbRes, docEmbeddings] = await Promise.all([
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: [data.query],
      }),
      getCachedOrComputeEmbeddings({
        ai,
        organizationId: orgId,
        entityType: 'attendance',
        items,
      }),
    ]);

    const queryVec = extractEmbeddingVector(queryEmbRes);
    if (!queryVec) {
      res.status(502).json({ error: 'Could not generate search embedding.' });
      return;
    }

    const ranked = candidates
      .map((r) => {
        const vec = docEmbeddings.get(r.log.id);
        const score = vec ? cosineSimilarity(queryVec, vec) : 0;
        return { id: r.log.id, score: Math.round(score * 1000) / 1000 };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, data.limit ?? 50);

    res.json({
      matches: ranked,
      model: 'gemini-embedding-2',
      query: data.query,
    });
  } catch (err) {
    handleSmartError(res, err, 'Semantic attendance search failed.');
  }
});

const commuteDelaySchema = z.object({
  organizationId: z.number().int().positive().optional(),
  origin: z.string().trim().min(2).max(200),
  reason: z.string().trim().max(400).optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

// Live Google Maps grounded commute delay check tied to late arrival reviews
router.post(
  '/api/maps/commute-delay',
  requireAuth,
  requireRoles([
    'super_admin',
    'org_owner',
    'school_owner',
    'business_owner',
    'admin',
    'school_admin',
    'hr_management',
    'teacher_supervisor',
    'teacher',
    'work_supervisor',
  ]),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Commute delay lookup requires a configured GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const data = commuteDelaySchema.parse(req.body);
      const orgId = resolveOrgId(req);
      const [org] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1);

      if (!org) {
        res.status(404).json({ error: 'Organization not found.' });
        return;
      }

      const destParts = [org.campusPlaceLabel, org.address, org.name].filter(Boolean);
      const destinationLabel = destParts.join(', ');
      const cLat = org.campusLat ? Number.parseFloat(org.campusLat) : NaN;
      const cLng = org.campusLng ? Number.parseFloat(org.campusLng) : NaN;
      const hasCoords = Number.isFinite(cLat) && Number.isFinite(cLng);

      const prompt = [
        `An administrator is reviewing a late arrival justification for ${org.name}.`,
        `Origin area or route: "${data.origin}".`,
        `Destination: "${destinationLabel}".`,
        data.targetDate ? `Target attendance date: ${data.targetDate}.` : '',
        data.reason ? `Stated reason: "${data.reason}".` : '',
        'Use Google Maps to summarize the typical driving and transit travel time, main corridors between the origin and destination, and any notable nearby landmarks, transit hubs, or route bottlenecks that could explain a delay. Keep it concise, factual, and formatted in clean bullet points for an administrator reviewing the request. Do not invent live road closures if unavailable; clearly distinguish typical route conditions from verified Google Maps place details.',
      ]
        .filter(Boolean)
        .join('\n');

      const mapTool: {
        type: 'google_maps';
        latitude?: number;
        longitude?: number;
      } = { type: 'google_maps' };

      if (hasCoords) {
        mapTool.latitude = cLat;
        mapTool.longitude = cLng;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        tools: [mapTool],
        store: false,
      });

      const placesByUrl = new Map<
        string,
        { name?: string; url: string; reviewSnippets?: unknown[] }
      >();

      for (const step of interaction.steps ?? []) {
        if (step.type === 'google_maps_result') {
          for (const entry of step.result ?? []) {
            for (const place of entry.places ?? []) {
              if (place.url && /^https?:\/\//i.test(place.url)) {
                placesByUrl.set(place.url, {
                  name: place.name,
                  url: place.url,
                  reviewSnippets: place.review_snippets,
                });
              }
            }
          }
        } else if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (
                  ann.type === 'place_citation' &&
                  ann.url &&
                  /^https?:\/\//i.test(ann.url) &&
                  !placesByUrl.has(ann.url)
                ) {
                  placesByUrl.set(ann.url, {
                    name: ann.name,
                    url: ann.url,
                    reviewSnippets: ann.review_snippets,
                  });
                } else if (
                  ann.type === 'url_citation' &&
                  ann.url &&
                  /^https?:\/\//i.test(ann.url) &&
                  !placesByUrl.has(ann.url)
                ) {
                  placesByUrl.set(ann.url, {
                    name: ann.title,
                    url: ann.url,
                  });
                }
              }
            }
          }
        }
      }

      res.json({
        summary: interaction.output_text || 'No route details were returned for this query.',
        origin: data.origin,
        destination: destinationLabel,
        places: Array.from(placesByUrl.values()),
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleSmartError(res, err, 'Commute delay lookup failed.');
    }
  },
);

export default router;
