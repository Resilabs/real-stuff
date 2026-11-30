import { DEFAULT_PRO, type ProState } from '../shared/pro';

/**
 * The public build's twin of classify.ts. There is no classifier client in a
 * public build: nothing is sent anywhere, and no text ever gets a verdict.
 */

export async function classifyTexts(texts: string[]): Promise<(number | null)[]> {
  return texts.map(() => null);
}

export async function checkLicence(): Promise<ProState> {
  return { ...DEFAULT_PRO };
}
