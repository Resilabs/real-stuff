import { featureInfo, type FeatureInfo } from '../shared/features';
import { BUILT_IN_SERVICE, CLASSIFIER_SITES, REVIEW, savePro, serviceBase, type ProState } from '../shared/pro';
import { el, fmt, send } from './common';

/** What the settings page lends this section, so that it can live in a file of its own. */
export interface SectionTools {
  section: (id: string, title: string, lead: string, children: (Node | string)[]) => HTMLElement;
  featureRow: (info: FeatureInfo, locked?: boolean) => HTMLElement;
}

const SITE_NAMES: Record<string, string> = { x: 'X', reddit: 'Reddit', linkedin: 'LinkedIn' };

/**
 * The "Real Stuff Pro" part of the settings page. The public build swaps this
 * file for pro-section.public.ts, which shows nothing (see build.mjs).
 */
export function proSection(pro: ProState, tools: SectionTools): HTMLElement | null {
  const active = pro.plan === 'pro';
  const key = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Paste your licence key', 'aria-label': 'Licence key' });
  key.value = pro.key;
  const service = el('input', { type: 'url', spellcheck: 'false', placeholder: BUILT_IN_SERVICE || 'https://', 'aria-label': 'Classifier service address' });
  service.value = pro.service;

  const status = active ? pro.note || 'Pro is active.' : pro.key ? pro.note || 'This key has not been checked yet.' : 'You are on the free plan.';
  const message = el('div', { class: active ? 'msg ok' : 'msg', role: 'status' }, [status]);
  const check = el('button', { class: 'btn primary', type: 'button' }, ['Save and check']);
  check.addEventListener('click', () => {
    check.disabled = true;
    message.textContent = 'Checking...';
    void savePro({ ...pro, key: key.value, service: service.value })
      .then(() => send({ t: 'pro-check' }))
      .then((result) => {
        // Saving re-renders this page; this covers the case where nothing changed.
        check.disabled = false;
        if (result) message.textContent = result.note || (result.plan === 'pro' ? 'Pro is active.' : 'You are on the free plan.');
      });
  });

  const sites = CLASSIFIER_SITES.map((site) => SITE_NAMES[site] ?? site).join(', ');
  const usable = serviceBase(pro) !== null;
  return tools.section(
    'pro',
    'Real Stuff Pro',
    'Everything above is free and runs on your device. Pro adds a second opinion from a classifier: a model trained to tell AI-made content from the real stuff, for posts that carry no label and mention no keyword.',
    [
      tools.featureRow(featureInfo('classifier'), !active),
      el('p', { class: 'small muted' }, [
        `What leaves your browser when this is on: the text of long posts (${REVIEW.minChars} characters or more, cut at ${fmt.format(REVIEW.maxChars)}) in the feeds of ${sites}, together with your licence key. Nothing else is sent: no addresses, no names, no browsing history, nothing from mail, documents or other sites. A classifier can be wrong, so anything it hides stays one click away behind a Show bar.`,
      ]),
      el('div', { class: 'field' }, [el('label', {}, ['Licence key']), key]),
      el('div', { class: 'field' }, [
        el('label', {}, ['Classifier service ', el('span', { class: 'muted small' }, [BUILT_IN_SERVICE ? '(leave empty for the official one)' : '(for development: this release has no official one yet)'])]),
        service,
      ]),
      el('div', { class: 'field' }, [check]),
      message,
      ...(pro.key && !usable ? [el('p', { class: 'small muted' }, ['Without a usable service address, nothing is sent anywhere.'])] : []),
    ],
  );
}
