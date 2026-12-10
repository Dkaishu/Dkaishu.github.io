import { LOCALE_META, withLocale, type Locale } from './i18n';

export interface Crumb {
  name: string;
  path: string;
}

export interface CollectionSchemaOptions {
  site: URL | undefined;
  locale: Locale;
  name: string;
  description: string;
  pathname: string;
  crumbs?: Crumb[];
}

export function homeLabel(locale: Locale): string {
  return locale === 'en' ? 'Home' : locale === 'zh-tw' ? '首頁' : '首页';
}

/**
 * 生成列表页通用的 CollectionPage + BreadcrumbList 结构化数据。
 */
export function collectionJsonLd(opts: CollectionSchemaOptions): object[] {
  const { site, locale, name, description, pathname, crumbs = [] } = opts;
  const abs = (p: string) => new URL(p, site).href;
  const pageUrl = abs(pathname);
  const trail: Crumb[] = [
    { name: homeLabel(locale), path: withLocale('/', locale) },
    ...crumbs,
    { name, path: pathname },
  ];

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name,
      description,
      url: pageUrl,
      inLanguage: LOCALE_META[locale].htmlLang,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: trail.map((c, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: c.name,
        item: abs(c.path),
      })),
    },
  ];
}
