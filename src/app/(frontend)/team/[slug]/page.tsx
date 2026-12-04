import React from 'react'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

import { MediumImpactHero } from '@/heros/MediumImpact'
import { getCachedPageBanners } from '@/utilities/getPageBanners'
import type { Media } from '@/payload-types'
import RichText from '@/components/RichText'
import { TeamContactForm } from './TeamContactForm.client'
import { JsonLdScript, buildGraphSchema, getAttorneySchema } from '@/utilities/schemaGenerator'
import { getServerSideURL } from '@/utilities/getURL'

export const revalidate = 60

type Args = {
  params: Promise<{
    slug?: string
  }>
}

interface LinkedPracticeArea {
  title: string
  slug: string
}

interface TeamAccreditation {
  title: string
  issuingBody?: string | null
  year?: string | null
  url?: string | null
}

interface TeamAward {
  title: string
  organization?: string | null
  year?: string | null
  description?: string | null
}

interface TeamMemberDetail {
  id: string
  name: string
  slug: string
  jobTitle: string
  jobRole: string
  imageUrl: string
  background?: any
  backgroundFallback?: string[]
  practiceAreas: LinkedPracticeArea[]
  accreditations?: TeamAccreditation[]
  awards?: TeamAward[]
  contact: {
    email?: string
    phone?: string
    officeLocation?: string
  }
  socialLinks: {
    linkedin?: string
    instagram?: string
    facebook?: string
    x?: string
  }
}

const fallbackTeamDetails: Record<string, TeamMemberDetail> = {
  'amelia-clover': {
    id: 'amelia-clover',
    name: 'Amelia Clover',
    slug: 'amelia-clover',
    jobTitle: 'Senior Advisor',
    jobRole: 'founder',
    imageUrl: '/assets/img/team/team-1.jpg',
    backgroundFallback: [
      'Amelia Clover has over twenty years of distinguished practice advising multinational corporations, private equity firms, and high-net-worth individuals on complex corporate governance, mergers, and strategic cross-border disputes.',
      'Known for her incisive legal acumen and steadfast advocacy, Amelia works closely with board members and general counsel to safeguard institutional value while navigating volatile regulatory landscapes across the UK and European jurisdictions.',
      'Prior to founding her senior advisory practice at A L Law, Amelia led the corporate litigation practice at a premier Magic Circle firm in the City of London and served on several legal oversight commissions.',
    ],
    practiceAreas: [
      { title: 'Corporate & Commercial Law', slug: 'corporate-commercial-law' },
      { title: 'Regulatory Compliance & Governance', slug: 'regulatory-compliance-governance' },
      { title: 'Strategic Cross-Border Disputes', slug: 'strategic-cross-border-disputes' },
    ],
    contact: {
      email: 'a.clover@al-lawassociates.com',
      phone: '+44 (0) 20 7946 0128',
      officeLocation: '100 Pall Mall, St. James’s, London SW1Y 5NQ',
    },
    socialLinks: {
      facebook: 'https://www.facebook.com',
      x: 'https://twitter.com',
      linkedin: 'https://www.linkedin.com',
      instagram: 'https://www.instagram.com',
    },
  },
  'steve-rhodes': {
    id: 'steve-rhodes',
    name: 'Steve Rhodes',
    slug: 'steve-rhodes',
    jobTitle: 'Health Coach & Legal Consultant',
    jobRole: 'writer',
    imageUrl: '/assets/img/team/team-2.jpg',
    backgroundFallback: [
      'Steve Rhodes brings unique dual expertise in healthcare regulation, medical negligence law, and institutional risk mitigation, advising NHS trusts, healthcare innovators, and private practitioners.',
      'Steve is frequently retained to draft comprehensive regulatory compliance roadmaps and defend complex disciplinary investigations before healthcare governing bodies in the United Kingdom.',
    ],
    practiceAreas: [
      { title: 'Healthcare Regulation', slug: 'healthcare-regulation' },
      { title: 'Medical Governance', slug: 'medical-governance' },
      { title: 'Institutional Compliance', slug: 'institutional-compliance' },
    ],
    contact: {
      email: 's.rhodes@al-lawassociates.com',
      phone: '+44 (0) 20 7946 0134',
      officeLocation: '100 Pall Mall, St. James’s, London SW1Y 5NQ',
    },
    socialLinks: {
      facebook: 'https://www.facebook.com',
      x: 'https://twitter.com',
      linkedin: 'https://www.linkedin.com',
    },
  },
  'grace-elizabeth': {
    id: 'grace-elizabeth',
    name: 'Grace Elizabeth',
    slug: 'grace-elizabeth',
    jobTitle: 'Underwriter & Partner',
    jobRole: 'founder',
    imageUrl: '/assets/img/team/team-3.jpg',
    backgroundFallback: [
      'Grace Elizabeth specialises in high-value commercial insurance disputes, contractual risk assessment, and financial reinsurance litigation across the London market and international reinsurance hubs.',
      'With profound technical insight into underwriting criteria and policy risk covenants, Grace represents institutional underwriters and corporate insureds in multi-million-pound commercial claims.',
    ],
    practiceAreas: [
      { title: 'Commercial Insurance & Underwriting', slug: 'commercial-insurance-underwriting' },
      { title: 'Reinsurance Litigation', slug: 'reinsurance-litigation' },
      { title: 'Financial Dispute Resolution', slug: 'financial-dispute-resolution' },
    ],
    contact: {
      email: 'g.elizabeth@al-lawassociates.com',
      phone: '+44 (0) 20 7946 0155',
      officeLocation: '100 Pall Mall, St. James’s, London SW1Y 5NQ',
    },
    socialLinks: {
      facebook: 'https://www.facebook.com',
      x: 'https://twitter.com',
      linkedin: 'https://www.linkedin.com',
      instagram: 'https://www.instagram.com',
    },
  },
  'michael-james': {
    id: 'michael-james',
    name: 'Michael James',
    slug: 'michael-james',
    jobTitle: 'Claims Adjuster & Senior Solicitor',
    jobRole: 'writer',
    imageUrl: '/assets/img/team/team-4.jpg',
    backgroundFallback: [
      'Michael James has extensive expertise resolving contentious dispute claims and regulatory reviews. He delivers decisive advice designed to protect assets and achieve rapid settlement where commercial viability dictates.',
    ],
    practiceAreas: [
      { title: 'Claims Negotiation', slug: 'claims-negotiation' },
      { title: 'Contentious Property Claims', slug: 'contentious-property-claims' },
      { title: 'Arbitration', slug: 'arbitration' },
    ],
    contact: {
      email: 'm.james@al-lawassociates.com',
      phone: '+44 (0) 20 7946 0162',
      officeLocation: '100 Pall Mall, St. James’s, London SW1Y 5NQ',
    },
    socialLinks: {
      facebook: 'https://www.facebook.com',
      x: 'https://twitter.com',
      linkedin: 'https://www.linkedin.com',
    },
  },
  'tommy-hilfiger': {
    id: 'tommy-hilfiger',
    name: 'Tommy Hilfiger',
    slug: 'tommy-hilfiger',
    jobTitle: 'Marketing Lead & IP Counsel',
    jobRole: 'designer',
    imageUrl: '/assets/img/team/team-5.jpg',
    backgroundFallback: [
      'Tommy leads intellectual property protection, brand strategy enforcement, and trademark licensing for enterprise and boutique luxury clients throughout the UK and internationally.',
    ],
    practiceAreas: [
      { title: 'Intellectual Property', slug: 'intellectual-property' },
      { title: 'Brand & Trademark Licensing', slug: 'brand-trademark-licensing' },
      { title: 'Copyright Protection', slug: 'copyright-protection' },
    ],
    contact: {
      email: 't.hilfiger@al-lawassociates.com',
      phone: '+44 (0) 20 7946 0177',
      officeLocation: '100 Pall Mall, St. James’s, London SW1Y 5NQ',
    },
    socialLinks: {
      facebook: 'https://www.facebook.com',
      x: 'https://twitter.com',
      linkedin: 'https://www.linkedin.com',
    },
  },
  'florence-welch': {
    id: 'florence-welch',
    name: 'Florence Welch',
    slug: 'florence-welch',
    jobTitle: 'Legal Director',
    jobRole: 'manager',
    imageUrl: '/assets/img/team/team-6.jpg',
    backgroundFallback: [
      'Florence Welch provides comprehensive leadership across our corporate dispute teams, overseeing complex High Court litigation, international arbitration, and strategic commercial settlements.',
    ],
    practiceAreas: [
      { title: 'High Court Litigation', slug: 'high-court-litigation' },
      { title: 'International Arbitration', slug: 'international-arbitration' },
      { title: 'Corporate Dispute Strategy', slug: 'corporate-dispute-strategy' },
    ],
    contact: {
      email: 'f.welch@al-lawassociates.com',
      phone: '+44 (0) 20 7946 0199',
      officeLocation: '100 Pall Mall, St. James’s, London SW1Y 5NQ',
    },
    socialLinks: {
      facebook: 'https://www.facebook.com',
      x: 'https://twitter.com',
      linkedin: 'https://www.linkedin.com',
      instagram: 'https://www.instagram.com',
    },
  },
}

export default async function TeamMemberProfilePage({ params: paramsPromise }: Args) {
  const { slug } = await paramsPromise
  if (!slug) return notFound()

  const [payload, pageBanners] = await Promise.all([
    getPayload({ config: configPromise }),
    getCachedPageBanners(),
  ])

  let member: TeamMemberDetail | null = null
  let relatedCases: Array<{ id: string; title: string; slug: string; excerpt?: string | null }> = []
  let authoredPosts: Array<{ id: string; title: string; slug: string; postType: string }> = []
  let memberReviews: Array<{
    id: string
    reviewerName: string
    source: string
    rating: number
    reviewText: string
  }> = []

  try {
    const { docs } = await payload.find({
      collection: 'team',
      where: {
        slug: {
          equals: slug,
        },
      },
      depth: 2,
      limit: 1,
    })

    if (docs && docs.length > 0) {
      const doc: any = docs[0]
      const linkedUserId =
        doc.user && typeof doc.user === 'object' ? doc.user.id : doc.user || null

      const [casesRes, reviewsRes, postsRes] = await Promise.all([
        payload
          .find({
            collection: 'cases',
            where: { teamMember: { equals: doc.id } },
            limit: 6,
            depth: 0,
          })
          .catch(() => ({ docs: [] })),
        payload
          .find({
            collection: 'testimonials',
            where: { teamMember: { equals: doc.id } },
            limit: 6,
            depth: 0,
          })
          .catch(() => ({ docs: [] })),
        linkedUserId
          ? payload
              .find({
                collection: 'posts',
                where: { authors: { contains: linkedUserId } },
                limit: 6,
                depth: 0,
              })
              .catch(() => ({ docs: [] }))
          : Promise.resolve({ docs: [] }),
      ])

      relatedCases = (casesRes.docs || [])
        .filter((c: any) => c && c.slug && c.title)
        .map((c: any) => ({
          id: String(c.id),
          title: String(c.title),
          slug: String(c.slug),
          excerpt: c.excerpt || null,
        }))

      memberReviews = (reviewsRes.docs || [])
        .filter((r: any) => r && r.reviewText)
        .map((r: any) => ({
          id: String(r.id),
          reviewerName: String(r.reviewerName || 'Verified Client'),
          source: String(r.source || 'ReviewSolicitors'),
          rating: Number(r.rating) || 5,
          reviewText: String(r.reviewText),
        }))

      authoredPosts = (postsRes.docs || [])
        .filter((p: any) => p && p.slug && p.title)
        .map((p: any) => ({
          id: String(p.id),
          title: String(p.title),
          slug: String(p.slug),
          postType: p.postType === 'news' ? 'news' : 'guide',
        }))
      let avatarUrl = '/assets/img/team/team-1.jpg'
      if (doc.avatar && typeof doc.avatar === 'object' && doc.avatar.url) {
        avatarUrl = doc.avatar.url
      }

      const practiceAreas: LinkedPracticeArea[] = Array.isArray(doc.practiceAreas)
        ? doc.practiceAreas
            .filter((pa: any) => pa && typeof pa === 'object' && pa.slug && pa.title)
            .map((pa: any) => ({
              title: String(pa.title),
              slug: String(pa.slug),
            }))
        : []

      const accreditations: TeamAccreditation[] = Array.isArray(doc.accreditations)
        ? doc.accreditations
            .filter((a: any) => a && a.title)
            .map((a: any) => ({
              title: String(a.title),
              issuingBody: a.issuingBody || null,
              year: a.year || null,
              url: a.url || null,
            }))
        : []

      const awards: TeamAward[] = Array.isArray(doc.awards)
        ? doc.awards
            .filter((a: any) => a && a.title)
            .map((a: any) => ({
              title: String(a.title),
              organization: a.organization || null,
              year: a.year || null,
              description: a.description || null,
            }))
        : []

      member = {
        id: String(doc.id),
        name: doc.name,
        slug: doc.slug,
        jobTitle: doc.jobTitle,
        jobRole: doc.jobRole,
        imageUrl: avatarUrl,
        background: doc.background,
        practiceAreas,
        accreditations,
        awards,
        contact: {
          email: doc.contact?.email,
          phone: doc.contact?.phone,
          officeLocation: doc.contact?.officeLocation || '100 Pall Mall, London',
        },
        socialLinks: {
          facebook: doc.socialLinks?.facebook,
          x: doc.socialLinks?.x,
          linkedin: doc.socialLinks?.linkedin,
          instagram: doc.socialLinks?.instagram,
        },
      }
    }
  } catch (err) {
    console.error('Error fetching team member by slug:', err)
  }

  // Fallback to static demo profile if not in CMS
  if (!member) {
    member = fallbackTeamDetails[slug] || null
  }

  if (!member) {
    return notFound()
  }

  const bannerMedia = (pageBanners?.team?.media || pageBanners?.defaultBanner?.media) as Media

  const fb = member.socialLinks.facebook?.trim() || ''
  const tw = member.socialLinks.x?.trim() || ''
  const li = member.socialLinks.linkedin?.trim() || ''
  const ig = member.socialLinks.instagram?.trim() || ''
  const hasSocials = Boolean(fb || tw || li || ig)

  return (
    <article className="team-detail font-body">
      <JsonLdScript
        schema={buildGraphSchema({
          pageUrl: `${getServerSideURL()}/team/${slug}`,
          pageTitle: `${member.name} | A L Law`,
          primaryNode: getAttorneySchema(
            member,
            getServerSideURL(),
            `${getServerSideURL()}/team/${slug}`,
          ),
        })}
      />
      {/* 1. Medium Impact Hero Banner matching Conbix Breadcrumb */}
      <MediumImpactHero
        type="mediumImpact"
        title={member.name}
        innerTitle={member.name}
        breadcrumbs={[{ label: 'Team', url: '/team' }, { label: member.name }]}
        media={bannerMedia}
      />

      {/* 2. Conbix 2-Column Team Single Layout */}
      <div className="team__single">
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
            {/* Left Column: Portrait, Social, Contact Info (5 Cols) */}
            <div className="lg:col-span-5">
              <div className="team__single-left">
                <div className="team__single-left-thumb">
                  <img src={member.imageUrl} alt={member.name} />
                  {hasSocials && (
                    <div className="team__single-left-thumb-social">
                      <ul>
                        {fb && (
                          <li>
                            <a
                              href={fb}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label="Facebook"
                            >
                              <i className="fab fa-facebook-f"></i>
                            </a>
                          </li>
                        )}
                        {tw && (
                          <li>
                            <a
                              href={tw}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label="X / Twitter"
                            >
                              <i className="fa-brands fa-x-twitter"></i>
                            </a>
                          </li>
                        )}
                        {li && (
                          <li>
                            <a
                              href={li}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label="LinkedIn"
                            >
                              <i className="fab fa-linkedin-in"></i>
                            </a>
                          </li>
                        )}
                        {ig && (
                          <li>
                            <a
                              href={ig}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label="Instagram"
                            >
                              <i className="fab fa-instagram"></i>
                            </a>
                          </li>
                        )}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="team__single-left-info">
                  <span>{member.jobTitle}</span>
                  <h3>{member.name}</h3>

                  <div className="team__single-left-info-contact">
                    {member.contact.email && (
                      <div className="team__single-left-info-contact-item">
                        <i className="far fa-envelope"></i>
                        <div className="team__single-left-info-contact-item-info">
                          <span>Quick Email</span>
                          <h5>
                            <Link href={`mailto:${member.contact.email}`}>
                              {member.contact.email}
                            </Link>
                          </h5>
                        </div>
                      </div>
                    )}

                    {member.contact.phone && (
                      <div className="team__single-left-info-contact-item">
                        <i className="fal fa-phone-alt"></i>
                        <div className="team__single-left-info-contact-item-info">
                          <span>Tell With US</span>
                          <h5>
                            <Link href={`tel:${member.contact.phone}`}>{member.contact.phone}</Link>
                          </h5>
                        </div>
                      </div>
                    )}

                    {member.contact.officeLocation && (
                      <div className="team__single-left-info-contact-item">
                        <i className="far fa-map-marker-alt"></i>
                        <div className="team__single-left-info-contact-item-info">
                          <span>Office Location</span>
                          <h5>
                            <a
                              href="https://www.google.com/maps"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {member.contact.officeLocation}
                            </a>
                          </h5>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Background, Practice Areas & Form (7 Cols) */}
            <div className="lg:col-span-7">
              <div className="team__single-right">
                {/* Background Section (replaces Career Guidelines) */}
                <div className="team__single-right-experience">
                  <h3>Background</h3>
                  {member.background ? (
                    <RichText data={member.background} enableGutter={false} />
                  ) : (
                    <div className="prose dark:prose-invert max-w-none text-muted-foreground space-y-4 font-body leading-relaxed">
                      {member.backgroundFallback ? (
                        member.backgroundFallback.map((p, idx) => <p key={idx}>{p}</p>)
                      ) : (
                        <p>
                          Experienced legal practitioner dedicated to delivering strategic,
                          results-focused advice for clients across the UK and internationally.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Practice Areas Section — synced with PracticeAreas collection (clickable, no scale bars) */}
                {member.practiceAreas.length > 0 && (
                  <div className="team__single-right-skill mb-10">
                    <h3>Practice Areas</h3>
                    <p className="mb-5">
                      Explore the legal practice areas {member.name} advises on:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {member.practiceAreas.map((pa) => (
                        <Link
                          key={pa.slug}
                          href={`/practice-areas/${pa.slug}`}
                          className="group flex items-center justify-between gap-3 px-4 py-3.5 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-brand-charcoal hover:border-brand-crimson transition-colors"
                        >
                          <span className="font-heading font-semibold text-sm text-brand-charcoal dark:text-brand-white group-hover:text-brand-crimson transition-colors">
                            {pa.title}
                          </span>
                          <i
                            className="far fa-chevron-double-right text-xs text-brand-crimson shrink-0 transition-transform group-hover:translate-x-0.5"
                            aria-hidden="true"
                          ></i>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {/* Accreditations Section */}
                {member.accreditations && member.accreditations.length > 0 && (
                  <div className="team__single-right-experience mb-10">
                    <h3>Accreditations</h3>
                    <div className="space-y-3 mt-4">
                      {member.accreditations.map((acc, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-3 p-4 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-brand-charcoal"
                        >
                          <i
                            className="fal fa-badge-check text-brand-crimson text-lg mt-0.5 shrink-0"
                            aria-hidden="true"
                          ></i>
                          <div className="min-w-0">
                            <p className="font-heading font-semibold text-brand-charcoal dark:text-brand-white m-0">
                              {acc.url ? (
                                <a
                                  href={acc.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="hover:text-brand-crimson transition-colors"
                                >
                                  {acc.title}
                                </a>
                              ) : (
                                acc.title
                              )}
                            </p>
                            {(acc.issuingBody || acc.year) && (
                              <p className="text-xs text-brand-slate dark:text-gray-400 mt-1 m-0">
                                {[acc.issuingBody, acc.year].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Awards Section */}
                {member.awards && member.awards.length > 0 && (
                  <div className="team__single-right-experience mb-10">
                    <h3>Awards</h3>
                    <div className="space-y-3 mt-4">
                      {member.awards.map((award, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-3 p-4 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-brand-charcoal"
                        >
                          <i
                            className="fal fa-trophy text-brand-crimson text-lg mt-0.5 shrink-0"
                            aria-hidden="true"
                          ></i>
                          <div className="min-w-0">
                            <p className="font-heading font-semibold text-brand-charcoal dark:text-brand-white m-0">
                              {award.title}
                            </p>
                            {(award.organization || award.year) && (
                              <p className="text-xs text-brand-slate dark:text-gray-400 mt-1 m-0">
                                {[award.organization, award.year].filter(Boolean).join(' · ')}
                              </p>
                            )}
                            {award.description && (
                              <p className="text-sm text-brand-slate dark:text-gray-300 mt-2 m-0 leading-relaxed">
                                {award.description}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Notable Cases Section (TEAM-02) */}
                {relatedCases.length > 0 && (
                  <div className="team__single-right-experience mb-10">
                    <h3>Notable Cases</h3>
                    <div className="space-y-3 mt-4">
                      {relatedCases.map((c) => (
                        <div
                          key={c.id}
                          className="p-4 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-brand-charcoal"
                        >
                          <Link
                            href={`/cases/${c.slug}`}
                            className="font-heading font-semibold text-brand-charcoal dark:text-brand-white hover:text-brand-crimson transition-colors"
                          >
                            {c.title}
                          </Link>
                          {c.excerpt && (
                            <p className="text-sm text-brand-slate dark:text-gray-400 mt-1.5 m-0">
                              {c.excerpt}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Authored Guides & News Section (TEAM-02) */}
                {authoredPosts.length > 0 && (
                  <div className="team__single-right-experience mb-10">
                    <h3>Authored Guides &amp; News</h3>
                    <div className="space-y-3 mt-4">
                      {authoredPosts.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-3 p-4 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-brand-charcoal"
                        >
                          <Link
                            href={`/${p.postType === 'news' ? 'news' : 'guides'}/${p.slug}`}
                            className="font-heading font-semibold text-sm text-brand-charcoal dark:text-brand-white hover:text-brand-crimson transition-colors"
                          >
                            {p.title}
                          </Link>
                          <span className="text-[11px] uppercase tracking-wider font-semibold text-brand-crimson shrink-0">
                            {p.postType === 'news' ? 'News' : 'Guide'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Client Reviews Section (TEAM-02) */}
                {memberReviews.length > 0 && (
                  <div className="team__single-right-experience mb-10">
                    <h3>Client Reviews</h3>
                    <div className="space-y-3 mt-4">
                      {memberReviews.map((rev) => (
                        <div
                          key={rev.id}
                          className="p-4 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-brand-charcoal"
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="font-heading font-semibold text-sm text-brand-charcoal dark:text-brand-white">
                              {rev.reviewerName}
                            </span>
                            <span className="text-xs text-brand-crimson font-semibold">
                              {'★'.repeat(Math.min(5, Math.max(1, Math.round(rev.rating))))} · {rev.source}
                            </span>
                          </div>
                          <p className="text-sm text-brand-slate dark:text-gray-300 m-0 leading-relaxed italic">
                            &ldquo;{rev.reviewText}&rdquo;
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Direct Consultation / Contact Inquiry Form */}
                <TeamContactForm memberName={member.name} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </article>
  )
}
