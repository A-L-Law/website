/**
 * Repeatable WordPress -> Payload CMS Migration Script for A L Law
 *
 * Usage:
 *   pnpm exec tsx --env-file=.env.local scripts/migrate-wordpress/index.ts --dry-run --limit=5
 *   pnpm exec tsx --env-file=.env.local scripts/migrate-wordpress/index.ts
 *   pnpm exec tsx --env-file=.env.local scripts/migrate-wordpress/index.ts --only=practice-areas,team,pages
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createSimpleLexical,
  decodeHtmlEntities,
  htmlToLexical,
  stripHtmlToText,
} from './htmlToLexical'

const WP_BASE = 'https://al-lawassociates.com/wp-json/wp/v2'
const USER_AGENT = 'ALLaw-Payload-Migration/1.0'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '../..')
const MIGRATION_DIR = path.join(ROOT_DIR, 'migration')

// Protected Payload page slugs that must NEVER be overwritten
const PROTECTED_PAGE_SLUGS = new Set([
  'home',
  'about',
  'about-us',
  'contact',
  'contact-us',
])

// WordPress pages explicitly approved for migration into Payload `pages`
const ALLOWED_WP_LEGAL_PAGES = new Set([
  'privacy-policy',
  'complaints-procedure',
  'fees',
  'accessibility',
  'data-protection-complaints-form',
])

interface AuditEntry {
  collection: string
  slug: string
  title: string
  source: string
  action: 'created' | 'updated' | 'skipped' | 'dry-run' | 'drafted'
  missingFields: string[]
  notes?: string
}

interface RedirectEntry {
  from: string
  to: string
  statusCode: number
  reason: string
}

interface PracticeAreaMapFile {
  mainCategories: Array<{
    title: string
    slug: string
    icon: string
    summary: string
    subCategories: Array<{
      title: string
      slug: string
      icon: string
      summary: string
    }>
  }>
  legacyWpServiceSlugMap: Record<string, string>
  legacyWpPostCategoryMap: Record<string, string | null>
}

function parseArgs(argv: string[]) {
  const dryRun = argv.includes('--dry-run')
  const limitArg = argv.find((a) => a.startsWith('--limit='))
  const limit = limitArg ? Math.max(1, Number(limitArg.split('=')[1]) || 0) : Infinity
  const onlyArg = argv.find((a) => a.startsWith('--only='))
  const onlySet = onlyArg
    ? new Set(
        onlyArg
          .split('=')[1]
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
      )
    : null
  return { dryRun, limit, onlySet }
}

async function fetchWpAll<T = any>(endpoint: string, maxItems = Infinity): Promise<T[]> {
  const results: T[] = []
  let page = 1
  const perPage = Math.min(100, Number.isFinite(maxItems) ? maxItems : 100)

  while (results.length < maxItems) {
    const sep = endpoint.includes('?') ? '&' : '?'
    const url = `${WP_BASE}/${endpoint}${sep}per_page=${perPage}&page=${page}`
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
    if (!res.ok) {
      if (page === 1) {
        console.warn(`[WP Fetch] ${endpoint} returned HTTP ${res.status}`)
      }
      break
    }
    const totalPages = Number(res.headers.get('x-wp-totalpages') || 1)
    const batch = (await res.json()) as T[]
    if (!Array.isArray(batch) || batch.length === 0) break
    results.push(...batch)
    if (page >= totalPages) break
    page += 1
  }

  return Number.isFinite(maxItems) ? results.slice(0, maxItems) : results
}

function deriveJobRole(jobTitle: string): string {
  const lower = jobTitle.toLowerCase()
  if (lower.includes('director')) return 'director'
  if (lower.includes('founder')) return 'founder'
  if (lower.includes('partner')) return 'partner'
  if (lower.includes('foreign lawyer')) return 'registered-foreign-lawyer'
  if (lower.includes('consultant')) return 'consultant'
  if (lower.includes('senior')) return 'senior-solicitor'
  if (lower.includes('associate')) return 'associate'
  if (lower.includes('trainee')) return 'trainee'
  if (lower.includes('assistant')) return 'legal-assistant'
  return 'solicitor'
}

function buildDraftPracticeAreaCopy(title: string, summary: string, parentTitle?: string) {
  const scope = parentTitle ? `${title} (${parentTitle})` : title
  return {
    summary,
    description: createSimpleLexical([
      summary,
      `At A L Law, our specialist solicitors provide clear, strategic, and commercially focused advice on ${scope}. We work closely with individuals, families, and businesses across England and Wales to achieve practical, decisive outcomes.`,
      `Whether you require proactive planning, contract drafting, representation in negotiations, or urgent court action, our team delivers tailored guidance with transparent fee structures and direct partner-level access.`,
    ]),
    highlights: [
      { text: `Dedicated specialist advice in ${title}` },
      { text: 'Transparent fee structures and clear communication from day one' },
      { text: 'Regulated by the Solicitors Regulation Authority (SRA No. 627764)' },
    ],
    capabilities: [
      { item: `Initial case assessment and strategic ${title.toLowerCase()} advice` },
      { item: 'Negotiation, settlement, and alternative dispute resolution' },
      { item: 'Drafting and reviewing bespoke legal documentation' },
      { item: 'Representation before UK courts and tribunals where required' },
    ],
  }
}

function extractTestimonialsFromHtml(html: string, sourceLabel: string): Array<{
  reviewerName: string
  reviewText: string
  source: 'ReviewSolicitors' | 'Google Local Services' | 'Direct Client'
}> {
  const items: Array<{
    reviewerName: string
    reviewText: string
    source: 'ReviewSolicitors' | 'Google Local Services' | 'Direct Client'
  }> = []

  // Extract <blockquote> or paragraphs containing quoted testimonials
  const quoteRegex = /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi
  let match: RegExpExecArray | null
  let idx = 1
  while ((match = quoteRegex.exec(html)) !== null) {
    const text = stripHtmlToText(match[1])
    if (text.length >= 25) {
      items.push({
        reviewerName: `Verified Client ${idx++}`,
        reviewText: text,
        source: sourceLabel === 'reviews' ? 'ReviewSolicitors' : 'Direct Client',
      })
    }
  }

  return items
}

async function main() {
  const { dryRun, limit, onlySet } = parseArgs(process.argv.slice(2))
  const shouldRun = (step: string) => !onlySet || onlySet.has(step)

  console.log(
    `\n=== A L Law WordPress -> Payload Migration (${dryRun ? 'DRY RUN' : 'LIVE IMPORT'}${
      Number.isFinite(limit) ? `, limit=${limit}` : ''
    }) ===\n`,
  )

  const practiceAreaMap: PracticeAreaMapFile = JSON.parse(
    fs.readFileSync(path.join(MIGRATION_DIR, 'practice-area-map.json'), 'utf8'),
  )
  const existingRedirects: RedirectEntry[] = fs.existsSync(path.join(MIGRATION_DIR, 'redirects.json'))
    ? JSON.parse(fs.readFileSync(path.join(MIGRATION_DIR, 'redirects.json'), 'utf8'))
    : []

  const redirectMap = new Map<string, RedirectEntry>(
    existingRedirects.map((r) => [r.from.replace(/\/+$/, '') || '/', r]),
  )

  const auditEntries: AuditEntry[] = []
  const unmappedShortcodesLog: Array<{ source: string; shortcodes: string[] }> = []
  const brokenMediaLog: Array<{ wpId: number; url: string; reason: string }> = []

  // Only initialize Payload Local API during live runs (dry-run inspects WP & generates audit without DB writes)
  let payload: any = null
  if (!dryRun) {
    const [{ getPayload }, { default: configPromise }] = await Promise.all([
      import('payload'),
      import('@payload-config'),
    ])
    payload = await getPayload({ config: configPromise })
  }

  const wpMediaIdToPayloadId = new Map<number, string | number>()
  const practiceAreaSlugToId = new Map<string, string | number>()
  const wpCatIdToPayloadCatId = new Map<number, string | number>()
  const wpCatIdToPracticeAreaSlug = new Map<number, string | null>()

  // Pre-populate lookup maps from existing Payload records so --only=posts runs fast and links relations cleanly
  if (!dryRun && payload) {
    const [existingPas, existingCats, existingMedia] = await Promise.all([
      payload.find({ collection: 'practice-areas', limit: 200, overrideAccess: true }),
      payload.find({ collection: 'categories', limit: 200, overrideAccess: true }),
      payload.find({ collection: 'media', limit: 500, overrideAccess: true }),
    ])
    for (const pa of existingPas.docs) {
      if (pa.slug) practiceAreaSlugToId.set(pa.slug, pa.id)
    }
    const catSlugToId = new Map<string, string | number>()
    for (const c of existingCats.docs) {
      if (c.slug) catSlugToId.set(c.slug, c.id)
    }
    const mediaFilenameToId = new Map<string, string | number>()
    for (const m of existingMedia.docs) {
      if (m.filename) mediaFilenameToId.set(m.filename, m.id)
    }
    if (!shouldRun('categories')) {
      const wpCatsPre = await fetchWpAll('categories')
      for (const wc of wpCatsPre) {
        const existingId = catSlugToId.get(wc.slug)
        if (existingId) wpCatIdToPayloadCatId.set(wc.id, existingId)
      }
    }
    if (!shouldRun('media')) {
      const wpMediaPre = await fetchWpAll('media')
      for (const wm of wpMediaPre) {
        if (wm.source_url) {
          const fname = path.basename(new URL(wm.source_url).pathname)
          const existingId = mediaFilenameToId.get(fname)
          if (existingId) wpMediaIdToPayloadId.set(wm.id, existingId)
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 1. MEDIA
  // ---------------------------------------------------------------------------
  if (shouldRun('media')) {
    console.log('Step 1: Importing WordPress Media...')
    const wpMedia = await fetchWpAll('media', limit)
    console.log(`  Fetched ${wpMedia.length} media items from WordPress.`)

    for (const m of wpMedia) {
      const sourceUrl: string = m.source_url
      const filename = path.basename(new URL(sourceUrl).pathname)
      const alt = stripHtmlToText(m.alt_text || m.title?.rendered || filename)

      if (dryRun) {
        wpMediaIdToPayloadId.set(m.id, `dry-media-${m.id}`)
        continue
      }

      try {
        const existing = await payload.find({
          collection: 'media',
          where: { filename: { equals: filename } },
          limit: 1,
          overrideAccess: true,
            context: { disableRevalidate: true },
        })
        if (existing.docs.length > 0) {
          wpMediaIdToPayloadId.set(m.id, existing.docs[0].id)
          continue
        }

        const res = await fetch(sourceUrl, { headers: { 'User-Agent': USER_AGENT } })
        if (!res.ok) {
          brokenMediaLog.push({ wpId: m.id, url: sourceUrl, reason: `HTTP ${res.status}` })
          continue
        }
        const buffer = Buffer.from(await res.arrayBuffer())
        const created = await payload.create({
          collection: 'media',
          data: { alt },
          file: {
            data: buffer,
            mimetype: m.mime_type || res.headers.get('content-type') || 'application/octet-stream',
            name: filename,
            size: buffer.length,
          },
          overrideAccess: true,
            context: { disableRevalidate: true },
        })
        wpMediaIdToPayloadId.set(m.id, created.id)
      } catch (err) {
        brokenMediaLog.push({
          wpId: m.id,
          url: sourceUrl,
          reason: err instanceof Error ? err.message : 'Upload failed',
        })
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. PRACTICE AREAS (NEW 4 MAIN + 21 SUB HIERARCHY ONLY — NO LEGACY WP SERVICES)
  // ---------------------------------------------------------------------------
  if (shouldRun('practice-areas')) {
    console.log('Step 2: Creating new Practice Areas hierarchy (4 Main + 21 Sub-Categories)...')
    for (const main of practiceAreaMap.mainCategories) {
      const draft = buildDraftPracticeAreaCopy(main.title, main.summary)
      let mainId: string | number = `dry-pa-${main.slug}`

      if (!dryRun) {
        const existing = await payload.find({
          collection: 'practice-areas',
          where: { slug: { equals: main.slug } },
          limit: 1,
          overrideAccess: true,
            context: { disableRevalidate: true },
        })
        if (existing.docs.length > 0) {
          mainId = existing.docs[0].id
        } else {
          const created = await payload.create({
            collection: 'practice-areas',
            data: {
              title: main.title,
              slug: main.slug,
              icon: main.icon,
              summary: draft.summary,
              description: draft.description,
              highlights: draft.highlights,
              capabilities: draft.capabilities,
              _status: 'draft',
            },
            overrideAccess: true,
            context: { disableRevalidate: true },
          })
          mainId = created.id
        }
      }

      practiceAreaSlugToId.set(main.slug, mainId)
      auditEntries.push({
        collection: 'practice-areas',
        slug: main.slug,
        title: main.title,
        source: 'Drafted (New Main Category)',
        action: dryRun ? 'dry-run' : 'drafted',
        missingFields: ['heroImage', 'sidebarCtaImage', 'faqs', 'meta.title', 'meta.description', 'meta.image'],
        notes: 'Draft copy generated — review & publish in Payload Admin.',
      })

      for (const sub of main.subCategories) {
        const subDraft = buildDraftPracticeAreaCopy(sub.title, sub.summary, main.title)
        let subId: string | number = `dry-pa-${sub.slug}`

        if (!dryRun) {
          const existing = await payload.find({
            collection: 'practice-areas',
            where: { slug: { equals: sub.slug } },
            limit: 1,
            overrideAccess: true,
            context: { disableRevalidate: true },
          })
          if (existing.docs.length > 0) {
            subId = existing.docs[0].id
          } else {
            const created = await payload.create({
              collection: 'practice-areas',
              data: {
                title: sub.title,
                slug: sub.slug,
                parent: mainId,
                icon: sub.icon,
                summary: subDraft.summary,
                description: subDraft.description,
                highlights: subDraft.highlights,
                capabilities: subDraft.capabilities,
                _status: 'draft',
              },
              overrideAccess: true,
            context: { disableRevalidate: true },
            })
            subId = created.id
          }
        }

        practiceAreaSlugToId.set(sub.slug, subId)
        auditEntries.push({
          collection: 'practice-areas',
          slug: sub.slug,
          title: `${main.title} → ${sub.title}`,
          source: 'Drafted (New Sub-Category)',
          action: dryRun ? 'dry-run' : 'drafted',
          missingFields: ['heroImage', 'sidebarCtaImage', 'faqs', 'meta.title', 'meta.description', 'meta.image'],
          notes: `Parent: ${main.slug}. Draft copy generated — review & publish in Payload Admin.`,
        })
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. CATEGORIES (MAP LEGACY WP CATEGORIES TO PAYLOAD CATEGORIES + PRACTICE AREAS)
  // ---------------------------------------------------------------------------
  const wpCategories = await fetchWpAll('categories')
  const newsCategoryIds = new Set<number>()
  for (const cat of wpCategories) {
    const mappedPaSlug = practiceAreaMap.legacyWpPostCategoryMap[cat.slug] ?? null
    wpCatIdToPracticeAreaSlug.set(cat.id, mappedPaSlug)
    if (cat.slug === 'news') newsCategoryIds.add(cat.id)

    if (shouldRun('categories')) {
      const catTitle = decodeHtmlEntities(cat.name)
      const paId = mappedPaSlug ? practiceAreaSlugToId.get(mappedPaSlug) : undefined

      if (dryRun) {
        wpCatIdToPayloadCatId.set(cat.id, `dry-cat-${cat.slug}`)
      } else {
        const existing = await payload.find({
          collection: 'categories',
          where: { slug: { equals: cat.slug } },
          limit: 1,
          overrideAccess: true,
            context: { disableRevalidate: true },
        })
        if (existing.docs.length > 0) {
          wpCatIdToPayloadCatId.set(cat.id, existing.docs[0].id)
        } else {
          const created = await payload.create({
            collection: 'categories',
            data: {
              title: catTitle,
              slug: cat.slug,
              ...(paId ? { practiceArea: paId } : {}),
            },
            overrideAccess: true,
            context: { disableRevalidate: true },
          })
          wpCatIdToPayloadCatId.set(cat.id, created.id)
        }
      }
    }
  }

  // Fetch all WP pages once for Team, Testimonials, and Legal Pages
  const allWpPages = await fetchWpAll('pages')
  const wpPageById = new Map<number, any>(allWpPages.map((p) => [p.id, p]))
  const ourTeamPage = allWpPages.find((p) => p.slug === 'our-team')

  // ---------------------------------------------------------------------------
  // 4. TEAM (/our-team/* WP Pages -> Payload `team` collection)
  // ---------------------------------------------------------------------------
  if (shouldRun('team') && ourTeamPage) {
    console.log('Step 4: Migrating Our Team pages into Team collection...')
    const teamWpPages = allWpPages
      .filter((p) => p.parent === ourTeamPage.id)
      .slice(0, limit)

    for (const p of teamWpPages) {
      const rawTitle = decodeHtmlEntities(p.title?.rendered || p.slug)
      const [parsedName, parsedRole] = rawTitle.split(/\s*[–—-]\s*/)
      const name = (parsedName || rawTitle).trim()
      const jobTitle = (parsedRole || 'Solicitor').trim()
      const cleanSlug = p.slug.replace(/-\d+$/, '')
      const { lexical, unmappedShortcodes } = htmlToLexical(p.content?.rendered || '')

      if (unmappedShortcodes.length > 0) {
        unmappedShortcodesLog.push({ source: `wp:page:${p.slug}`, shortcodes: unmappedShortcodes })
      }

      const avatarId = p.featured_media ? wpMediaIdToPayloadId.get(p.featured_media) : undefined
      const awards =
        cleanSlug === 'amanjit-lalli'
          ? [
              {
                title: 'Resolution Practitioner of the Year',
                organization: 'Resolution',
                year: '2026',
                description: 'Recognised for outstanding dedication to family and children law.',
              },
            ]
          : []

      if (!dryRun) {
        const existing = await payload.find({
          collection: 'team',
          where: { slug: { equals: cleanSlug } },
          limit: 1,
          overrideAccess: true,
            context: { disableRevalidate: true },
        })
        if (existing.docs.length === 0) {
          await payload.create({
            collection: 'team',
            data: {
              name,
              slug: cleanSlug,
              jobTitle,
              jobRole: deriveJobRole(jobTitle),
              ...(avatarId ? { avatar: avatarId } : {}),
              background: lexical,
              awards,
            },
            overrideAccess: true,
            context: { disableRevalidate: true },
          })
        }
      }

      auditEntries.push({
        collection: 'team',
        slug: cleanSlug,
        title: `${name} (${jobTitle})`,
        source: `WP Page /our-team/${p.slug}`,
        action: dryRun ? 'dry-run' : 'created',
        missingFields: [
          ...(!avatarId ? ['avatar'] : []),
          'practiceAreas (assign new Practice Area relationships)',
          'accreditations',
          ...(awards.length === 0 ? ['awards'] : []),
          'contact.email',
          'contact.phone',
          'socialLinks',
          'meta',
        ],
      })
    }
  }

  // ---------------------------------------------------------------------------
  // 5. TESTIMONIALS & REVIEWS -> Payload `testimonials` collection
  // ---------------------------------------------------------------------------
  if (shouldRun('testimonials')) {
    console.log('Step 5: Syncing Testimonials & Reviews into Testimonials collection...')
    const reviewPages = allWpPages.filter((p) => p.slug === 'testimonials' || p.slug === 'reviews')
    let syncedCount = 0

    for (const rp of reviewPages) {
      const extracted = extractTestimonialsFromHtml(rp.content?.rendered || '', rp.slug).slice(
        0,
        limit,
      )
      for (const item of extracted) {
        syncedCount += 1
        if (!dryRun) {
          await payload.create({
            collection: 'testimonials',
            data: {
              reviewerName: item.reviewerName,
              source: item.source,
              rating: 5,
              reviewText: item.reviewText,
              verified: true,
            },
            overrideAccess: true,
            context: { disableRevalidate: true },
          })
        }
      }
    }

    auditEntries.push({
      collection: 'testimonials',
      slug: 'testimonials-sync',
      title: `Testimonials & Reviews Sync (${syncedCount} extracted)`,
      source: 'WP Pages: /testimonials & /reviews',
      action: dryRun ? 'dry-run' : syncedCount > 0 ? 'created' : 'skipped',
      missingFields: [
        'Verify reviewer names & ratings (WP pages may embed ReviewSolicitors/Google widgets via JS/shortcodes that cannot be scraped via REST)',
        'Link teamMember relationships where applicable',
      ],
    })
  }

  // ---------------------------------------------------------------------------
  // 6. PAGES (APPROVED LEGAL PAGES + DATA PROTECTION FORM + NEW AML & DIVERSITY PAGES)
  // ---------------------------------------------------------------------------
  if (shouldRun('pages')) {
    console.log('Step 6: Migrating approved legal pages & creating AML / Diversity / Cookie pages...')

    // 6a. Ensure Data Protection Complaints Payload Form exists
    let dpFormId: string | number = 'dry-form-dp-complaints'
    if (!dryRun) {
      const existingForm = await payload.find({
        collection: 'forms',
        where: { title: { equals: 'Data Protection Complaints Form' } },
        limit: 1,
        overrideAccess: true,
            context: { disableRevalidate: true },
      })
      if (existingForm.docs.length > 0) {
        dpFormId = existingForm.docs[0].id
      } else {
        const createdForm = await payload.create({
          collection: 'forms',
          data: {
            title: 'Data Protection Complaints Form',
            layout: 'grid-2col',
            submitButtonLabel: 'Submit Complaint',
            confirmationType: 'message',
            confirmationMessage: createSimpleLexical([
              'Thank you. Your Data Protection complaint has been received by our Data Protection Officer and will be acknowledged within 5 working days.',
            ]),
            fields: [
              { blockType: 'text', name: 'name', label: 'Full Name', width: 50, required: true },
              { blockType: 'email', name: 'email', label: 'Email Address', width: 50, required: true },
              { blockType: 'text', name: 'phone', label: 'Telephone Number', width: 50, required: false },
              { blockType: 'text', name: 'reference', label: 'Matter Reference (if applicable)', width: 50, required: false },
              {
                blockType: 'textarea',
                name: 'message',
                label: 'Details of Your Data Protection Complaint',
                width: 100,
                required: true,
              },
              {
                blockType: 'upload',
                name: 'supportingDocument',
                label: 'Supporting Document (Optional)',
                uploadCollection: 'media',
                maxFileSize: 10485760,
                width: 100,
                required: false,
              },
            ],
          },
          overrideAccess: true,
            context: { disableRevalidate: true },
        })
        dpFormId = createdForm.id
      }
    }

    // 6b. Migrate approved WP legal pages
    for (const p of allWpPages) {
      if (PROTECTED_PAGE_SLUGS.has(p.slug)) continue
      if (!ALLOWED_WP_LEGAL_PAGES.has(p.slug)) continue

      const title = decodeHtmlEntities(p.title?.rendered || p.slug)
      const { lexical, unmappedShortcodes } = htmlToLexical(p.content?.rendered || '')
      if (unmappedShortcodes.length > 0) {
        unmappedShortcodesLog.push({ source: `wp:page:${p.slug}`, shortcodes: unmappedShortcodes })
      }

      const isDpFormPage = p.slug === 'data-protection-complaints-form'
      const layout = isDpFormPage
        ? [
            {
              blockType: 'formBlock',
              title,
              formTitle: 'Submit a Data Protection Complaint',
              content: lexical,
              form: dpFormId,
              layout: 'grid-2col',
            },
          ]
        : [
            {
              blockType: 'content',
              columns: [{ size: 'full', richText: lexical }],
            },
          ]

      if (!dryRun) {
        const existing = await payload.find({
          collection: 'pages',
          where: { slug: { equals: p.slug } },
          limit: 1,
          overrideAccess: true,
            context: { disableRevalidate: true },
        })
        if (existing.docs.length === 0) {
          await payload.create({
            collection: 'pages',
            data: {
              title,
              slug: p.slug,
              hero: { type: 'lowImpact', richText: createSimpleLexical([title]) },
              layout,
              _status: 'published',
            },
            overrideAccess: true,
            context: { disableRevalidate: true },
          })
        }
      }

      auditEntries.push({
        collection: 'pages',
        slug: p.slug,
        title,
        source: `WP Page /${p.slug}`,
        action: dryRun ? 'dry-run' : 'created',
        missingFields: [
          'meta.title',
          'meta.description',
          'meta.image',
          ...(isDpFormPage
            ? ['Configure recipient email address on "Data Protection Complaints Form" in Forms']
            : []),
        ],
      })
    }

    // 6c. Draft newly requested compliance pages (AML, Diversity & Inclusion, Cookie Policy)
    const newCompliancePages = [
      {
        slug: 'anti-money-laundering',
        title: 'Anti-Money Laundering & Client Identification Policy',
        paragraphs: [
          'A L Law Associates Ltd (authorised and regulated by the Solicitors Regulation Authority, SRA No. 627764) is committed to preventing money laundering and terrorist financing in accordance with the Money Laundering, Terrorist Financing and Transfer of Funds (Information on the Payer) Regulations 2017 and the Proceeds of Crime Act 2002.',
          'Before we can act for you or accept funds into our client account, we are legally required to verify your identity, residential address, and where applicable, the source of funds and source of wealth for your transaction.',
          'We use secure electronic identity verification checks alongside certified identity documentation. Please note that we cannot accept cash payments above our firm limit and reserve the right to decline or cease acting if satisfactory verification cannot be completed.',
        ],
      },
      {
        slug: 'diversity-and-inclusion',
        title: 'Diversity and Inclusion',
        paragraphs: [
          'At A L Law, we are committed to promoting equality, diversity, and inclusion across our firm, our recruitment practices, and the legal services we deliver to clients.',
          'In accordance with Solicitors Regulation Authority (SRA) transparency requirements, we periodically collect, report, and publish anonymised workforce diversity data to ensure our firm reflects and serves our diverse communities fairly.',
          '[Placeholder: Insert latest SRA Diversity Survey summary statistics and firm equality statement prior to publishing.]',
        ],
      },
      {
        slug: 'cookie-policy',
        title: 'Cookie Policy',
        paragraphs: [
          'This Cookie Policy explains how A L Law Associates Ltd uses cookies and similar technologies when you visit our website.',
          'Essential cookies are required for core site functionality and security. Analytics and marketing cookies (including Google Analytics 4 via Google Consent Mode v2) are only activated after you provide explicit consent through our Cookie Consent banner.',
          'You can update or withdraw your cookie preferences at any time by clicking "Cookie Settings" in the website footer.',
        ],
      },
    ]

    for (const cp of newCompliancePages) {
      if (!dryRun) {
        const existing = await payload.find({
          collection: 'pages',
          where: { slug: { equals: cp.slug } },
          limit: 1,
          overrideAccess: true,
            context: { disableRevalidate: true },
        })
        if (existing.docs.length === 0) {
          await payload.create({
            collection: 'pages',
            data: {
              title: cp.title,
              slug: cp.slug,
              hero: { type: 'lowImpact', richText: createSimpleLexical([cp.title]) },
              layout: [
                {
                  blockType: 'content',
                  columns: [{ size: 'full', richText: createSimpleLexical(cp.paragraphs) }],
                },
              ],
              _status: 'draft',
            },
            overrideAccess: true,
            context: { disableRevalidate: true },
          })
        }
      }

      auditEntries.push({
        collection: 'pages',
        slug: cp.slug,
        title: cp.title,
        source: 'Drafted (New Compliance Page)',
        action: dryRun ? 'dry-run' : 'drafted',
        missingFields: ['Legal review of draft text', 'meta.title', 'meta.description', 'Publish when approved'],
      })
    }
  }

  // ---------------------------------------------------------------------------
  // 7. POSTS (118 WP Posts -> Payload `posts`: News vs Guides)
  // ---------------------------------------------------------------------------
  if (shouldRun('posts')) {
    console.log('Step 7: Migrating WordPress Posts into News & Guides...')
    const wpPosts = await fetchWpAll('posts', limit)
    console.log(`  Fetched ${wpPosts.length} posts from WordPress.`)

    for (const post of wpPosts) {
      const title = decodeHtmlEntities(post.title?.rendered || post.slug)
      const isNews = Array.isArray(post.categories) && post.categories.some((id: number) => newsCategoryIds.has(id))
      const postType = isNews ? 'news' : 'guide'
      const { lexical, unmappedShortcodes } = htmlToLexical(post.content?.rendered || '')
      const excerpt = stripHtmlToText(post.excerpt?.rendered || '').slice(0, 300)

      if (unmappedShortcodes.length > 0) {
        unmappedShortcodesLog.push({ source: `wp:post:${post.slug}`, shortcodes: unmappedShortcodes })
      }

      // Resolve primary Practice Area from WP categories
      let primaryPaSlug: string | null = null
      const payloadCatIds: Array<string | number> = []
      for (const catId of post.categories || []) {
        const mappedCatId = wpCatIdToPayloadCatId.get(catId)
        if (mappedCatId) payloadCatIds.push(mappedCatId)
        if (!primaryPaSlug) {
          primaryPaSlug = wpCatIdToPracticeAreaSlug.get(catId) || null
        }
      }
      const practiceAreaId = primaryPaSlug ? practiceAreaSlugToId.get(primaryPaSlug) : undefined
      const heroImageId = post.featured_media ? wpMediaIdToPayloadId.get(post.featured_media) : undefined

      // Log 301 redirect from legacy root WP post URL (/{slug}) to /{news|guides}/{slug}
      const fromPath = `/${post.slug}`
      const toPath = `/${isNews ? 'news' : 'guides'}/${post.slug}`
      if (!redirectMap.has(fromPath)) {
        redirectMap.set(fromPath, {
          from: fromPath,
          to: toPath,
          statusCode: 301,
          reason: `Legacy WP post moved to ${isNews ? 'News' : 'Guides'} hub`,
        })
      }

      let postFallbackNote: string | undefined
      if (!dryRun) {
        const existing = await payload.find({
          collection: 'posts',
          where: { slug: { equals: post.slug } },
          limit: 1,
          overrideAccess: true,
          context: { disableRevalidate: true },
        })
        if (existing.docs.length === 0) {
          const basePostData = {
            title,
            slug: post.slug,
            postType,
            excerpt: excerpt || undefined,
            ...(heroImageId ? { heroImage: heroImageId } : {}),
            ...(practiceAreaId ? { practiceArea: practiceAreaId } : {}),
            ...(payloadCatIds.length > 0 ? { categories: payloadCatIds } : {}),
            publishedAt: post.date_gmt ? `${post.date_gmt}Z` : post.date,
            _status: 'published' as const,
          }
          try {
            await payload.create({
              collection: 'posts',
              data: {
                ...basePostData,
                content: lexical,
              },
              overrideAccess: true,
              context: { disableRevalidate: true },
            })
          } catch (postErr) {
            const fallbackParagraphs = stripHtmlToText(post.content?.rendered || '')
              .split(/(?<=[.!?])\s+(?=[A-Z])/)
              .map((s) => s.trim())
              .filter(Boolean)
              .reduce<string[]>((acc, sentence) => {
                if (acc.length === 0 || acc[acc.length - 1].length > 350) {
                  acc.push(sentence)
                } else {
                  acc[acc.length - 1] += ' ' + sentence
                }
                return acc
              }, [])
            await payload.create({
              collection: 'posts',
              data: {
                ...basePostData,
                content: createSimpleLexical(
                  fallbackParagraphs.length > 0 ? fallbackParagraphs : [title],
                ),
              },
              overrideAccess: true,
              context: { disableRevalidate: true },
            })
            postFallbackNote = `Simplified rich text due to Lexical validation (${
              postErr instanceof Error ? postErr.message : 'validation error'
            })`
          }
        }
      }

      auditEntries.push({
        collection: `posts (${postType})`,
        slug: post.slug,
        title,
        source: `WP Post /${post.slug}`,
        action: dryRun ? 'dry-run' : 'created',
        missingFields: [
          ...(!heroImageId ? ['heroImage'] : []),
          ...(!practiceAreaId ? ['practiceArea'] : []),
          'authors',
          'meta.title',
          'meta.description',
        ],
      })
    }
  }

  // ---------------------------------------------------------------------------
  // 8. VACANCIES (job-listings) & EVENTS (etn)
  // ---------------------------------------------------------------------------
  const ensureForm = async (formTitle: string, submitLabel: string): Promise<string | number> => {
    if (dryRun) return `dry-form-${formTitle}`
    const found = await payload.find({
      collection: 'forms',
      where: { title: { equals: formTitle } },
      limit: 1,
      overrideAccess: true,
    })
    if (found.docs.length > 0) return found.docs[0].id
    const created = await payload.create({
      collection: 'forms',
      data: {
        title: formTitle,
        layout: 'grid-2col',
        submitButtonLabel: submitLabel,
        confirmationType: 'message',
        confirmationMessage: createSimpleLexical(['Thank you for your submission. Our team will be in touch shortly.']),
        fields: [
          { blockType: 'text', name: 'name', label: 'Full Name', width: 50, required: true },
          { blockType: 'email', name: 'email', label: 'Email Address', width: 50, required: true },
          { blockType: 'text', name: 'phone', label: 'Telephone Number', width: 100, required: false },
          { blockType: 'textarea', name: 'message', label: 'Message / Cover Note', width: 100, required: true },
          {
            blockType: 'upload',
            name: 'cv',
            label: 'Upload CV / Supporting Document (PDF, DOC, DOCX)',
            uploadCollection: 'media',
            maxFileSize: 10485760,
            width: 100,
            required: false,
          },
        ],
      },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })
    return created.id
  }

  if (shouldRun('vacancies')) {
    console.log('Step 8a: Migrating WP Job Listings into Vacancies...')
    const vacancyFormId = await ensureForm('Vacancy Application Form', 'Submit Application')
    const wpJobs = await fetchWpAll('job-listings', limit)
    for (const job of wpJobs) {
      const title = decodeHtmlEntities(job.title?.rendered || job.slug)
      const { lexical, unmappedShortcodes } = htmlToLexical(job.content?.rendered || '')
      if (unmappedShortcodes.length > 0) {
        unmappedShortcodesLog.push({ source: `wp:job:${job.slug}`, shortcodes: unmappedShortcodes })
      }
      if (!dryRun) {
        const existing = await payload.find({
          collection: 'vacancies',
          where: { slug: { equals: job.slug } },
          limit: 1,
          overrideAccess: true,
          context: { disableRevalidate: true },
        })
        if (existing.docs.length === 0) {
          await payload.create({
            collection: 'vacancies',
            data: {
              title,
              slug: job.slug,
              content: lexical,
              contactSection: {
                title: 'Apply for This Role',
                formTitle: `Apply — ${title}`,
                form: vacancyFormId,
              },
              _status: 'published',
            },
            overrideAccess: true,
            context: { disableRevalidate: true },
          })
        }
      }
      auditEntries.push({
        collection: 'vacancies',
        slug: job.slug,
        title,
        source: `WP Job /job/${job.slug}`,
        action: dryRun ? 'dry-run' : 'created',
        missingFields: ['heroImage', 'Verify Vacancy Application Form HR recipient email', 'meta'],
      })
    }
  }

  if (shouldRun('events')) {
    console.log('Step 8b: Migrating WP Events (etn) into Events...')
    const eventFormId = await ensureForm('Event RSVP Form', 'Register Attendance')
    const wpEvents = await fetchWpAll('etn', limit)
    for (const ev of wpEvents) {
      const title = decodeHtmlEntities(ev.title?.rendered || ev.slug)
      const { lexical, unmappedShortcodes } = htmlToLexical(ev.content?.rendered || '')
      if (unmappedShortcodes.length > 0) {
        unmappedShortcodesLog.push({ source: `wp:event:${ev.slug}`, shortcodes: unmappedShortcodes })
      }
      if (!dryRun) {
        const existing = await payload.find({
          collection: 'events',
          where: { slug: { equals: ev.slug } },
          limit: 1,
          overrideAccess: true,
          context: { disableRevalidate: true },
        })
        if (existing.docs.length === 0) {
          await payload.create({
            collection: 'events',
            data: {
              title,
              slug: ev.slug,
              content: lexical,
              contactSection: {
                title: 'Register for This Event',
                formTitle: `RSVP — ${title}`,
                form: eventFormId,
              },
              _status: 'published',
            },
            overrideAccess: true,
            context: { disableRevalidate: true },
          })
        }
      }
      auditEntries.push({
        collection: 'events',
        slug: ev.slug,
        title,
        source: `WP Event /events/${ev.slug}`,
        action: dryRun ? 'dry-run' : 'created',
        missingFields: ['eventDate', 'heroImage', 'Verify Event RSVP Form recipient email', 'meta'],
      })
    }
  }

  // ---------------------------------------------------------------------------
  // 9. WRITE UPDATED REDIRECTS & POST-MIGRATION GAP AUDIT
  // ---------------------------------------------------------------------------
  const sortedRedirects = Array.from(redirectMap.values())
  fs.writeFileSync(
    path.join(MIGRATION_DIR, 'redirects.json'),
    JSON.stringify(sortedRedirects, null, 2) + '\n',
    'utf8',
  )

  const auditMdLines: string[] = [
    '# Post-Migration Manual Update & Gap Audit',
    '',
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Mode:** ${dryRun ? 'Dry Run (no database writes)' : 'Live Import'}`,
    `- **Limit:** ${Number.isFinite(limit) ? limit : 'Unlimited (full migration)'}`,
    `- **Total Audited Documents:** ${auditEntries.length}`,
    `- **Total Logged 301 Redirects:** ${sortedRedirects.length} (see \`migration/redirects.json\`)`,
    '',
    '---',
    '',
    '## 1. Protected & Manually Rebuilt Pages (Intentionally Skipped)',
    '- **Protected Payload Pages (never overwritten):** `home`, `about` / `about-us` (to be manually created), `contact` / `contact-us`',
    '- **Skipped WordPress Pages:** `our-services` (and all 17 legacy WP service pages — replaced by new 25-item Practice Areas hierarchy), `our-team` (bios migrated to `Team` collection), `blog`, `vacancies`, `free-consultation`, `testimonials` & `reviews` (synced to `Testimonials` collection), `lawconnect`, `sitemap`, `etn-tags`, `etn_category`',
    '',
    '---',
    '',
    '## 2. Document-by-Document Manual Entry Checklist',
    '',
    '| Collection | Slug | Title | Source | Status | Fields Requiring Manual Entry |',
    '|---|---|---|---|---|---|',
  ]

  for (const entry of auditEntries) {
    const missing = entry.missingFields.length > 0 ? entry.missingFields.join(', ') : 'None'
    auditMdLines.push(
      `| ${entry.collection} | \`${entry.slug}\` | ${entry.title.replace(/\|/g, '\\|')} | ${entry.source} | ${entry.action} | ${missing} |`,
    )
  }

  auditMdLines.push('', '---', '', '## 3. Unmapped WordPress Shortcodes Detected', '')
  if (unmappedShortcodesLog.length === 0) {
    auditMdLines.push('None detected in processed items.')
  } else {
    for (const item of unmappedShortcodesLog) {
      auditMdLines.push(`- **${item.source}:** \`${item.shortcodes.join('`, `')}\``)
    }
  }

  auditMdLines.push('', '---', '', '## 4. Broken or Unreachable Media Links', '')
  if (brokenMediaLog.length === 0) {
    auditMdLines.push('None detected in processed items.')
  } else {
    for (const item of brokenMediaLog) {
      auditMdLines.push(`- **WP Media #${item.wpId}** (${item.url}): ${item.reason}`)
    }
  }

  fs.writeFileSync(
    path.join(MIGRATION_DIR, 'MANUAL_UPDATE_AUDIT.md'),
    auditMdLines.join('\n') + '\n',
    'utf8',
  )

  console.log(`\nDone! Generated:`)
  console.log(`  - migration/redirects.json (${sortedRedirects.length} entries)`)
  console.log(`  - migration/MANUAL_UPDATE_AUDIT.md (${auditEntries.length} audited documents)\n`)
  process.exit(0)
}

main().catch((err) => {
  console.error('[Migration Fatal Error]', err?.message || err)
  if (err?.data?.errors) {
    console.error('[Validation Errors]', JSON.stringify(err.data.errors, null, 2))
  }
  process.exit(1)
})
