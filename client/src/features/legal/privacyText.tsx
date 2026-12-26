// The Privacy Policy's text (last updated December 26, 2026: what your public profile shows, and that search engines
// may list it and the study sets you make). Its page is Legal.tsx.
import type { LegalSection } from "./LegalSkeleton.tsx";

export const PRIVACY_UPDATED = "December 26, 2026";

export const PRIVACY: LegalSection[] = [
  {
    title: "1. Introduction",
    body: (
      <>
      <p>
        RetainLearn is a spaced repetition and flashcard service operated and maintained by Kush Surti ("the Developer"). We respect your privacy and take a deliberate, minimal approach to handling your data. This policy describes what we collect, how we use it, and the rights you have over it.
      </p>
      </>
    ),
  },
  {
    title: "2. Data We Collect",
    body: (
      <>
      <ul>
        <li><strong>Identity data:</strong> your name and username.</li>
        <li><strong>Contact data:</strong> your email address, provided either at registration or via Google OAuth.</li>
        <li><strong>Authentication data:</strong> for password-based accounts, a salted hash of your password (we never store the password itself); for Google sign-in, a reference to your Google account ID. Sessions are maintained via signed, HTTP-only cookies.</li>
        <li><strong>Usage data:</strong> the flashcards, study sets, quizzes, and review history you create on the platform, plus aggregated learning progress used to power features like spaced repetition and your profile.</li>
        <li><strong>Technical data:</strong> IP address, browser, and device information processed at the network edge by Cloudflare for security and abuse prevention.</li>
      </ul>
      </>
    ),
  },
  {
    title: "3. How We Use Your Data",
    body: (
      <>
      <ul>
        <li>To create and authenticate your account.</li>
        <li>To provide the core service — saving your decks, computing spaced repetition schedules, and showing your progress.</li>
        <li>To show your public profile: every account has a page with your name and username, the study sets you've made and their subjects, and the days you studied if you choose to show them. The study sets and skill paths you make, and the changes you make to other people's, show your username too. Anyone can see these pages, and search engines such as Google may list them. Your email address is never shown, and you can change your name and username, or stop showing the days you studied, under Your profile at any time.</li>
        <li>To protect the service against abuse, brute-force login attempts, and DDoS via rate limiting and Cloudflare.</li>
      </ul>
      <p>
        We do <strong>not</strong> sell your data. We do not run third-party advertising trackers and we do not use your study content to train external models.
      </p>
      </>
    ),
  },
  {
    title: "4. Cookies and What Your Browser Keeps",
    body: (
      <>
      <p>
        RetainLearn uses a small number of cookies that are essential to the service:
      </p>
      <ul>
        <li><strong>Session cookies</strong> (signed, HTTP-only) — keep you logged in across requests.</li>
        <li><strong>CSRF token cookie</strong> — paired with a request header to prevent cross-site request forgery on state-changing API calls.</li>
      </ul>
      <p>
        The app also keeps a few things in your browser's own storage, on your device. They aren't cookies, and none of them is sent to us, except a class you try without an account, which is saved to your account when you sign in:
      </p>
      <ul>
        <li><strong>A sign-in note</strong> — whether you may be signed in, so the app knows to check. Your session itself is only in the cookies above.</li>
        <li><strong>Your choices</strong> — light or dark, the code language you last picked in the editor, and, without an account, what the classroom shows of each round.</li>
        <li><strong>Your campus as you last saw it</strong> — in 2D or 3D, and its subjects, so it appears at once. Removed when you sign out.</li>
        <li><strong>Unsaved edits</strong> — changes to a study set not saved yet, kept for up to 30 days so a closed tab loses nothing. Removed when you sign out.</li>
        <li><strong>A class tried without an account</strong> — kept until you sign in.</li>
        <li><strong>The day's bell</strong> — so it rings once a day.</li>
        <li><strong>An update note</strong> — while a tab is open, whether the app has just reloaded itself to load a new version.</li>
      </ul>
      <p>
        To count visits, we use Cloudflare Web Analytics, which sets no cookies and doesn't follow you from site to site. We do not use advertising or tracking cookies.
      </p>
      </>
    ),
  },
  {
    title: "5. Data Storage and Security",
    body: (
      <>
      <ul>
        <li><strong>Authentication:</strong> passwords are hashed with bcrypt; Google OAuth users authenticate directly with Google and we never see their password.</li>
        <li><strong>Database:</strong> data is stored in MongoDB, hosted on an Oracle Cloud virtual machine.</li>
        <li><strong>Network:</strong> Cloudflare provides DDoS protection and SSL/TLS encryption for all traffic.</li>
        <li><strong>Access control:</strong> only the Developer has administrative access to the database, and only for service operation, debugging, and support.</li>
      </ul>
      </>
    ),
  },
  {
    title: "6. Third Parties We Rely On",
    body: (
      <>
      <ul>
        <li><strong>Google</strong> — OAuth sign-in (only when you choose Google sign-in).</li>
        <li><strong>Oracle Cloud</strong> — server hosting.</li>
        <li><strong>Cloudflare</strong> — DNS, CDN, DDoS protection, TLS termination, and counting visits (Web Analytics, without cookies).</li>
      </ul>
      <p>
        We share only the minimum information required for these services to function. We do not transfer or sell your personal data to any other party.
      </p>
      </>
    ),
  },
  {
    title: "7. Your Rights",
    body: (
      <>
      <p>You can request to:</p>
      <ul>
        <li>Access a copy of the personal data we hold about you.</li>
        <li>Correct inaccurate or incomplete information.</li>
        <li>Delete your account and the personal data associated with it.</li>
        <li>Export your decks and study history in a portable format.</li>
      </ul>
      <p>
        To exercise any of these rights, email us using the address in the contact section below. We aim to respond within a reasonable timeframe.
      </p>
      </>
    ),
  },
  {
    title: "8. Children's Privacy",
    body: (
      <>
      <p>
        RetainLearn is not directed to children under the age of 13 and we do not knowingly collect personal data from anyone under 13. If you believe a child under 13 has provided us with personal data, please contact us and we will delete it.
      </p>
      </>
    ),
  },
  {
    title: "9. Changes to This Policy",
    body: (
      <>
      <p>
        This policy may be updated from time to time. The "Last updated" date at the top of this page indicates when the most recent change was made. Material changes will be reflected here, and continued use of the service after such changes constitutes acceptance.
      </p>
      </>
    ),
  },
  {
    title: "10. Contact",
    body: (
      <>
      <p>
        Questions, requests, or concerns? Reach out at{" "}
        <a href="mailto:hello@retainlearn.com">hello@retainlearn.com</a>.
      </p>
      </>
    ),
  },
];
