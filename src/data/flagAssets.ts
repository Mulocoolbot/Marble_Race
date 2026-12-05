import { COUNTRY_BY_CODE } from './countries';

const rawFlagGlob = import.meta.glob('../../node_modules/flag-icons/flags/4x3/*.svg', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const FLAG_URL_BY_ISO2: Record<string, string> = {};

for (const [assetPath, url] of Object.entries(rawFlagGlob)) {
  const match = /\/([a-z]{2})\.svg$/i.exec(assetPath);
  if (match && typeof url === 'string' && url.length > 0) {
    FLAG_URL_BY_ISO2[match[1]!.toLowerCase()] = url;
  }
}

export function getOfficialFlagUrl(iso2?: string | null): string | null {
  if (!iso2) {
    return null;
  }
  const normalized = iso2.trim().toLowerCase();
  return FLAG_URL_BY_ISO2[normalized] ?? null;
}

export function getOfficialFlagUrlByCountryCode(code?: string | null): string | null {
  if (!code) {
    return null;
  }
  const country = COUNTRY_BY_CODE[code];
  if (!country) {
    return null;
  }
  return getOfficialFlagUrl(country.iso2);
}

export const OFFICIAL_FLAG_ASSET_COUNT: number = Object.keys(FLAG_URL_BY_ISO2).length;
