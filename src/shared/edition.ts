/**
 * Which edition this build is.
 *
 * The public build, the one that goes to the store, swaps every file that has
 * a ".public.ts" twin for that twin (see build.mjs). This file's twin says
 * false, so the public build has no Pro section in settings and never asks a
 * classifier about anything, whatever is in storage. "node build.mjs --pro"
 * keeps the files as they are.
 */
export const PRO_BUILD: boolean = true;
