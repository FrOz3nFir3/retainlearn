// The app's own screens: a class, a match, the daily penalties and training, and signing in or up. They take the whole
// screen (no bars), and they're kept out of search results: a class at /study-sets/<id>/review is the set's page
// to a search engine, under the site's generic title, and a sign-in page is nothing to find.
import { isClassPath } from "#features/classes/modes.ts";

export const isFullScreen = (pathname: string): boolean => isClassPath(pathname) || pathname.startsWith("/stadium/") || pathname === "/sign-in" || pathname === "/sign-up";
