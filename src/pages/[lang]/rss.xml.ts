import type { APIContext } from 'astro';
import { buildRss } from '../../lib/feeds';
import { NON_DEFAULT_LOCALES, type Locale } from '../../lib/i18n';

export function getStaticPaths() {
  return NON_DEFAULT_LOCALES.map((lang) => ({ params: { lang } }));
}

export async function GET(context: APIContext) {
  return buildRss(context.site!, context.params.lang as Locale);
}
