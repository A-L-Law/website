/**
 * WordPress HTML + WPBakery Shortcode -> Payload Lexical JSON Converter
 *
 * - Strips WPBakery layout wrappers ([vc_row], [vc_column], [vc_column_text], etc.)
 *   while preserving inner editorial HTML.
 * - Flags any unrecognized shortcodes and inline image URLs for MANUAL_UPDATE_AUDIT.md.
 * - Converts standard HTML blocks (h1-h4, p, ul/ol/li, blockquote, strong/em/u, a)
 *   into valid Payload Lexical editor state JSON.
 */

export interface LexicalConversionResult {
  lexical: Record<string, any>
  unmappedShortcodes: string[]
  inlineImageUrls: string[]
  plainText: string
}

const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#038;': '&',
  '&#8211;': '–',
  '&#8212;': '—',
  '&#8216;': '‘',
  '&#8217;': '’',
  '&#8220;': '“',
  '&#8221;': '”',
  '&#8230;': '…',
  '&nbsp;': ' ',
  '&pound;': '£',
}

export function decodeHtmlEntities(input: string): string {
  if (!input) return ''
  let out = input
  for (const [entity, char] of Object.entries(HTML_ENTITIES)) {
    out = out.split(entity).join(char)
  }
  out = out.replace(/&#(\d+);/g, (_, num) => {
    const code = Number(num)
    return Number.isFinite(code) ? String.fromCharCode(code) : _
  })
  return out
}

export function stripHtmlToText(html: string): string {
  if (!html) return ''
  const cleaned = cleanWpShortcodes(html).html
  return decodeHtmlEntities(cleaned.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Strips known WPBakery / Visual Composer layout shortcodes while keeping inner content.
 * Collects unknown shortcodes for the migration gap audit.
 */
export function cleanWpShortcodes(rawHtml: string): {
  html: string
  unmappedShortcodes: string[]
} {
  let html = rawHtml || ''
  const unmappedShortcodes: string[] = []

  // Remove [vc_raw_html ...]base64[/vc_raw_html] blocks (typically RankMath breadcrumbs or embeds)
  html = html.replace(/\[vc_raw_html[^\]]*\][\s\S]*?\[\/vc_raw_html\]/gi, '')

  // Convert [vc_custom_heading text="..." ...] to <h2>text</h2>
  html = html.replace(/\[vc_custom_heading([^\]]*)\]/gi, (_, attrs: string) => {
    const textMatch = attrs.match(/text=(?:"|&#8221;|&#8220;)([^"&#]+)(?:"|&#8221;|&#8243;)/i)
    return textMatch ? `<h2>${textMatch[1]}</h2>` : ''
  })

  // Unwrap known WPBakery container shortcodes (keep inner content)
  const knownVcTags = [
    'vc_row',
    'vc_row_inner',
    'vc_column',
    'vc_column_inner',
    'vc_column_text',
    'vc_section',
    'vc_tta_section',
    'vc_tta_accordion',
    'vc_tta_tabs',
    'vc_toggle',
    'vc_empty_space',
    'vc_separator',
    'vc_single_image',
    'vc_btn',
    'vc_icon',
  ]
  const vcPattern = new RegExp(`\\[\\/?(?:${knownVcTags.join('|')})(?:\\s[^\\]]*)?\\]`, 'gi')
  html = html.replace(vcPattern, '')

  // Detect any remaining WordPress shortcodes (e.g. [contact-form-7 ...], [etn ...])
  const remaining = html.match(/\[[a-zA-Z0-9_-]+(?:\s[^\]]*)?\]/g) || []
  for (const sc of remaining) {
    if (!unmappedShortcodes.includes(sc)) {
      unmappedShortcodes.push(sc)
    }
  }
  // Strip remaining shortcodes so raw brackets don't leak into Lexical prose
  html = html.replace(/\[\/?[a-zA-Z0-9_-]+(?:\s[^\]]*)?\]/g, '')

  return { html, unmappedShortcodes }
}

function makeTextNode(text: string, format = 0): Record<string, any> {
  return {
    type: 'text',
    version: 1,
    text,
    format,
    detail: 0,
    mode: 'normal',
    style: '',
  }
}

function makeParagraphNode(children: Record<string, any>[]): Record<string, any> {
  return {
    type: 'paragraph',
    version: 1,
    direction: 'ltr',
    format: '',
    indent: 0,
    textFormat: 0,
    children: children.length > 0 ? children : [makeTextNode('')],
  }
}

/**
 * Parses inline HTML (strong, em, u, a) into Lexical inline nodes.
 */
function parseInlineNodes(fragment: string): Record<string, any>[] {
  const nodes: Record<string, any>[] = []
  const tokenRegex =
    /(<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>|<strong[^>]*>([\s\S]*?)<\/strong>|<b[^>]*>([\s\S]*?)<\/b>|<em[^>]*>([\s\S]*?)<\/em>|<i[^>]*>([\s\S]*?)<\/i>|<u[^>]*>([\s\S]*?)<\/u>)/gi

  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = tokenRegex.exec(fragment)) !== null) {
    if (match.index > lastIndex) {
      const plain = decodeHtmlEntities(fragment.slice(lastIndex, match.index).replace(/<[^>]+>/g, ''))
      if (plain.length > 0) {
        nodes.push(makeTextNode(plain, 0))
      }
    }

    if (match[2] !== undefined) {
      // Anchor link — validate URL is non-empty and valid http(s)/relative/mailto/tel
      const href = decodeHtmlEntities(match[2]).trim()
      const label = decodeHtmlEntities((match[3] || '').replace(/<[^>]+>/g, '')).trim()
      const isValidHref = /^(https?:\/\/|\/|mailto:|tel:)/i.test(href)
      if (label && isValidHref) {
        nodes.push({
          type: 'link',
          version: 3,
          direction: 'ltr',
          format: '',
          indent: 0,
          fields: {
            linkType: 'custom',
            newTab: href.startsWith('http'),
            url: href,
          },
          children: [makeTextNode(label, 0)],
        })
      } else if (label) {
        nodes.push(makeTextNode(label, 0))
      }
    } else if (match[4] !== undefined || match[5] !== undefined) {
      const txt = decodeHtmlEntities((match[4] ?? match[5] ?? '').replace(/<[^>]+>/g, ''))
      if (txt) nodes.push(makeTextNode(txt, 1)) // bold
    } else if (match[6] !== undefined || match[7] !== undefined) {
      const txt = decodeHtmlEntities((match[6] ?? match[7] ?? '').replace(/<[^>]+>/g, ''))
      if (txt) nodes.push(makeTextNode(txt, 2)) // italic
    } else if (match[8] !== undefined) {
      const txt = decodeHtmlEntities(match[8].replace(/<[^>]+>/g, ''))
      if (txt) nodes.push(makeTextNode(txt, 8)) // underline
    }

    lastIndex = tokenRegex.lastIndex
  }

  if (lastIndex < fragment.length) {
    const tail = decodeHtmlEntities(fragment.slice(lastIndex).replace(/<[^>]+>/g, ''))
    if (tail.length > 0) {
      nodes.push(makeTextNode(tail, 0))
    }
  }

  return nodes.filter((n) => (n.type === 'text' ? n.text.length > 0 : true))
}

/**
 * Converts HTML into a Payload Lexical editor state object.
 */
export function htmlToLexical(rawHtml: string): LexicalConversionResult {
  const { html, unmappedShortcodes } = cleanWpShortcodes(rawHtml)

  const inlineImageUrls: string[] = []
  const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi
  let imgMatch: RegExpExecArray | null
  while ((imgMatch = imgRegex.exec(html)) !== null) {
    if (imgMatch[1]) inlineImageUrls.push(imgMatch[1])
  }

  const children: Record<string, any>[] = []
  const blockRegex =
    /<(h[1-4]|p|ul|ol|blockquote)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi

  let match: RegExpExecArray | null
  while ((match = blockRegex.exec(html)) !== null) {
    const tag = match[1].toLowerCase()
    const inner = match[2]

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const inline = parseInlineNodes(inner)
      if (inline.length > 0) {
        children.push({
          type: 'heading',
          version: 1,
          tag,
          direction: 'ltr',
          format: '',
          indent: 0,
          children: inline,
        })
      }
    } else if (tag === 'p') {
      const inline = parseInlineNodes(inner)
      if (inline.length > 0) {
        children.push(makeParagraphNode(inline))
      }
    } else if (tag === 'blockquote') {
      const inline = parseInlineNodes(inner)
      if (inline.length > 0) {
        children.push({
          type: 'quote',
          version: 1,
          direction: 'ltr',
          format: '',
          indent: 0,
          children: inline,
        })
      }
    } else if (tag === 'ul' || tag === 'ol') {
      const liRegex = /<li(?:\s[^>]*)?>([\s\S]*?)<\/li>/gi
      const listItems: Record<string, any>[] = []
      let liMatch: RegExpExecArray | null
      let idx = 1
      while ((liMatch = liRegex.exec(inner)) !== null) {
        const inline = parseInlineNodes(liMatch[1])
        if (inline.length > 0) {
          listItems.push({
            type: 'listitem',
            version: 1,
            value: idx++,
            direction: 'ltr',
            format: '',
            indent: 0,
            children: inline,
          })
        }
      }
      if (listItems.length > 0) {
        children.push({
          type: 'list',
          version: 1,
          listType: tag === 'ol' ? 'number' : 'bullet',
          tag,
          start: 1,
          direction: 'ltr',
          format: '',
          indent: 0,
          children: listItems,
        })
      }
    }
  }

  const plainText = stripHtmlToText(rawHtml)

  // Fallback if content had text without block-level HTML tags
  if (children.length === 0 && plainText.length > 0) {
    children.push(makeParagraphNode([makeTextNode(plainText, 0)]))
  }

  return {
    lexical: {
      root: {
        type: 'root',
        version: 1,
        direction: 'ltr',
        format: '',
        indent: 0,
        children: children.length > 0 ? children : [makeParagraphNode([makeTextNode('')])],
      },
    },
    unmappedShortcodes,
    inlineImageUrls,
    plainText,
  }
}

export function createSimpleLexical(paragraphs: string[]): Record<string, any> {
  return {
    root: {
      type: 'root',
      version: 1,
      direction: 'ltr',
      format: '',
      indent: 0,
      children: paragraphs.map((p) => makeParagraphNode([makeTextNode(p, 0)])),
    },
  }
}
