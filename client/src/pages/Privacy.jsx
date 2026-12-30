import LegalLayout from '../components/LegalLayout.jsx';

export default function Privacy() {
  return (
    <LegalLayout title="Privacy Policy" updated="30 December 2026">
      <p>
        This policy explains what personal information Betbooks (“we”, “us”) collects, why, and
        what rights you have. Betbooks is a personal betting tracker at betbooks.co.uk. We aim to
        collect as little as possible and never sell your data. Betbooks is operated by Miles Brown, who is
        the data controller for the information described here.
      </p>

      <h2>1. What we collect</h2>
      <ul>
        <li><strong>Account details:</strong> your email address and username. Your password is stored only as a secure one-way hash — we never see or keep the plain text.</li>
        <li><strong>The data you enter:</strong> the bets you log (sport, selection, odds, stake, result and similar), your trackers, and your preferences and settings.</li>
        <li><strong>Technical basics:</strong> information needed to run the service securely, such as your login session token stored in your browser.</li>
      </ul>
      <p>We do not ask for or store payment card numbers ourselves — see “Third parties” below.</p>

      <h2>2. How we use it</h2>
      <ul>
        <li>to provide the service — to create your account, save your bets and calculate your stats;</li>
        <li>to keep the service secure and prevent abuse;</li>
        <li>to contact you about your account, such as a password-reset email you request;</li>
        <li>to send you occasional tips and reminders about keeping your bets up to date. Every one has an unsubscribe link, and you can switch them off any time under You → Emails; and</li>
        <li>to fix problems and improve how Betbooks works.</li>
      </ul>
      <p>We do not use your betting data for advertising, and we do not sell it to anyone.</p>

      <h2>3. Legal basis</h2>
      <p>
        Where UK/EU data protection law applies, we process your information to perform our contract
        with you (providing the service), on the basis of our legitimate interest in running and
        securing Betbooks, and to comply with legal obligations. Tips and reminder emails are sent on
        the basis of our legitimate interest in helping our users get value from the service, and you
        can object to them at any time by unsubscribing.
      </p>

      <h2>4. Cookies and local storage</h2>
      <p>
        Betbooks uses your browser’s local storage to keep you signed in and to remember small
        preferences (like a dismissed reminder). We don’t use advertising or tracking cookies by
        default.
      </p>
      <p>
        If you arrive from one of our adverts on X (formerly Twitter), we ask first whether we may use
        X’s measurement tool. Only if you say yes, X’s tool loads in your browser and tells X that you
        visited and, if you go on to create an account, that an account was created. X can use this to
        measure our adverts and to show them to people likely to be interested. We don’t send X your
        bets, your email address or any other account details. You can say no, and you can change your
        mind by clearing this site’s data in your browser.
      </p>

      <h2>5. Third parties</h2>
      <p>We share data only with the providers needed to run the service:</p>
      <ul>
        <li><strong>Hosting:</strong> our application and database are hosted on Render, which stores the data on our behalf.</li>
        <li><strong>Email:</strong> if you request a password reset, the email is sent through Resend, our email provider, which receives your email address and the message.</li>
        <li><strong>Slip scanning:</strong> if you use “Scan a bet”, the photo you upload is sent to Anthropic, the AI provider that reads it, so the bet details can be filled in for you. We don’t keep the image — only the bet details you choose to save.</li>
        <li><strong>Telegram:</strong> if you connect the Betbooks bot, Telegram tells us your chat ID and the name on your Telegram account, and we receive the tips you send the bot. The tip is read by the same AI provider that reads bet slips (see “Slip scanning”). We keep only the bet details, not the original message or image. You can disconnect at any time under You → Telegram, which removes the link to your chat.</li>
        <li><strong>Advert measurement (only if you agree):</strong> if you arrive from our advert on X and say yes to the question we ask, X receives the fact that you visited and that an account was created, as described under “Cookies and local storage”. It is not used for anyone who says no.</li>
        <li><strong>Payments:</strong> if you buy a paid plan, payment is handled by a payment processor (such as Stripe); they receive only what’s needed to take the payment.</li>
      </ul>
      <p>These providers process data under their own terms and only as needed to provide their service to us.</p>

      <h2>6. Sharing you choose</h2>
      <p>
        If you turn on a public share page, only the information you choose to reveal is made
        visible via a link you control. You can disable it at any time in your settings.
      </p>
      <p>
        If you also choose “List me in the community”, your display name and the stats you chose to
        share appear in the Community directory for other signed-in users, who can follow you and see
        your recent bets if you have that switched on. This is off unless you turn it on, and
        stopping sharing or switching it off removes you straight away. We never show your email address.
      </p>

      <h2>7. Keeping your data</h2>
      <p>
        We keep your information for as long as your account is active. If you delete your account,
        we delete your bets and personal data, except anything we’re required to keep by law.
      </p>

      <h2>8. Your rights</h2>
      <p>
        You can access and edit your data in the app at any time, and export a copy of your data. You
        can ask us to delete your account and associated data. Depending on where you live, you may
        also have rights to object to or restrict certain processing, or to complain to your data
        protection regulator (in the UK, the ICO).
      </p>

      <h2>9. Security</h2>
      <p>
        We use reasonable technical measures to protect your data, including hashed passwords and
        encrypted connections (HTTPS). No online service can be guaranteed 100% secure, so please
        use a strong, unique password.
      </p>

      <h2>10. Children</h2>
      <p>Betbooks is not intended for anyone under 18, and we don’t knowingly collect data from under-18s.</p>

      <h2>11. Changes</h2>
      <p>
        We may update this policy from time to time. The “last updated” date at the top shows the
        latest version, and we’ll flag material changes in the app where appropriate.
      </p>

      <h2>12. Contact</h2>
      <p>
        For any privacy question or request, email <a href="mailto:support@betbooks.co.uk">support@betbooks.co.uk</a>.
      </p>
    </LegalLayout>
  );
}
