import type { APIContext } from 'astro';
import { buildSearchIndex } from '../../lib/feeds';
import { NON_DEFAULT_LOCALES, type Locale } from '../../lib/i18n';

export function getStaticPaths() {
  return NON_DEFAULT_LOCALES.map((lang) => ({ params: { lang } }));
}

export async function GET(context: APIContext) {
  return buildSearchIndex(context.params.lang as Locale);
}
