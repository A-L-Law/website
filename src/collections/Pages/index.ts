import { richResultsField } from '@/fields/richResults'
import type { CollectionConfig } from 'payload'

import { authenticated } from '../../access/authenticated'
import { authenticatedOrPublished } from '../../access/authenticatedOrPublished'
import { Archive } from '../../blocks/ArchiveBlock/config'
import { CallToAction } from '../../blocks/CallToAction/config'
import { Content } from '../../blocks/Content/config'
import { FormBlock } from '../../blocks/Form/config'
import { MediaBlock } from '../../blocks/MediaBlock/config'
import { AboutBlock } from '../../blocks/AboutBlock/config'
import { BlogArchiveBlock } from '../../blocks/BlogArchiveBlock/config'
import { CTAFormBlock } from '../../blocks/CTAFormBlock/config'
import { CTAInlineBlock } from '../../blocks/CTAInlineBlock/config'
import { ExperienceBlock } from '../../blocks/ExperienceBlock/config'
import { PortfolioBlock } from '../../blocks/PortfolioBlock/config'
import { ServicesBlock } from '../../blocks/ServicesBlock/config'
import { TestimonialsBlock } from '../../blocks/TestimonialsBlock/config'
import { HistoryBlock } from '../../blocks/HistoryBlock/config'
import { WhoWeAreBlock } from '../../blocks/WhoWeAreBlock/config'
import { FAQBlock } from '../../blocks/FAQBlock/config'
import { SolutionsBlock } from '../../blocks/SolutionsBlock/config'
import { hero } from '@/heros/config'
import { slugField } from 'payload'
import { populatePublishedAt } from '../../hooks/populatePublishedAt'
import { generatePreviewPath } from '../../utilities/generatePreviewPath'
import { revalidateDelete, revalidatePage } from './hooks/revalidatePage'

import {
  MetaDescriptionField,
  MetaImageField,
  MetaTitleField,
  OverviewField,
  PreviewField,
} from '@payloadcms/plugin-seo/fields'

export const Pages: CollectionConfig<'pages'> = {
  slug: 'pages',
  access: {
    create: authenticated,
    delete: authenticated,
    read: authenticatedOrPublished,
    update: authenticated,
  },
  // This config controls what's populated by default when a page is referenced
  // https://payloadcms.com/docs/queries/select#defaultpopulate-collection-config-property
  // Type safe if the collection slug generic is passed to `CollectionConfig` - `CollectionConfig<'pages'>
  defaultPopulate: {
    title: true,
    slug: true,
  },
  admin: {
    defaultColumns: ['title', 'slug', 'updatedAt'],
    livePreview: {
      url: ({ data, req }) =>
        generatePreviewPath({
          slug: data?.slug,
          collection: 'pages',
          req,
        }),
    },
    preview: (data, { req }) =>
      generatePreviewPath({
        slug: data?.slug as string,
        collection: 'pages',
        req,
      }),
    useAsTitle: 'title',
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    {
      type: 'tabs',
      tabs: [
        {
          fields: [hero],
          label: 'Hero',
        },
        {
          fields: [
            {
              name: 'layout',
              type: 'blocks',
              blocks: [
                CallToAction,
                Content,
                MediaBlock,
                Archive,
                FormBlock,
                AboutBlock,
                BlogArchiveBlock,
                CTAFormBlock,
                CTAInlineBlock,
                ExperienceBlock,
                PortfolioBlock,
                ServicesBlock,
                TestimonialsBlock,
                HistoryBlock,
                WhoWeAreBlock,
                FAQBlock,
                SolutionsBlock,
              ],
              required: true,
              admin: {
                initCollapsed: true,
              },
            },
          ],
          label: 'Content',
        },
        {
          name: 'meta',
          label: 'SEO',
          fields: [
            OverviewField({
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
              imagePath: 'meta.image',
            }),
            MetaTitleField({
              hasGenerateFn: true,
            }),
            MetaImageField({
              relationTo: 'media',
            }),

            MetaDescriptionField({}),
            PreviewField({
              // if the `generateUrl` function is configured
              hasGenerateFn: true,

              // field paths to match the target field for data
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
            }),
          ],
        },
      ],
    },
    {
      name: 'publishedAt',
      type: 'date',
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'enableSubscribeBanner',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        position: 'sidebar',
        description: 'Enable subscribe__area newsletter banner above footer on this page',
      },
    },
    {
      name: 'entities',
      type: 'relationship',
      relationTo: 'entities',
      hasMany: true,
      label: 'Schema.org Entities',
      admin: {
        position: 'sidebar',
        description: 'Tag Schema.org entities mentioned on this page for connected @graph SEO.',
      },
    },
    richResultsField('pages'),
    slugField(),
  ],
  hooks: {
    afterChange: [revalidatePage],
    beforeChange: [populatePublishedAt],
    afterDelete: [revalidateDelete],
  },
  versions: {
    drafts: {
      autosave: {
        interval: 100, // We set this interval for optimal live preview
      },
      schedulePublish: true,
    },
    maxPerDoc: 50,
  },
}
