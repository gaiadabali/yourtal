import { getTranslations } from "next-intl/server";
import { PageContainer } from "@yourtal/ui/page-container";
import { PageHeader } from "@yourtal/ui/page-header";
import {
  getAutoplaySetting,
  getMeProfile,
  getMyLevels,
  getViewerArea,
  getNotificationPreferences,
  getSignInMethods,
  listConsents,
  listFollows,
  listInterests,
  listLinkedApps,
  listConnectedApps,
} from "@/features/me/me-data";
import { LogoutButton } from "@/features/me/logout-button";
import { MeProfileSection } from "@/features/me/me-profile-section";
import { MeEmailVerificationSection } from "@/features/me/email-verification";
import { MeLanguageSection } from "@/features/me/me-language-section";
import { MeAutoplaySection } from "@/features/me/me-autoplay-section";
import { MeAreaSection } from "@/features/me/me-area-section";
import { MeThemeSection } from "@/features/me/me-theme-section";
import { readThemeCookie } from "@/lib/api/session-cookies";
import { MeLevelsSection } from "@/features/me/me-levels-lazy";
import { MeRedeemSection } from "@/features/participation/me-redeem-section";
import { MeInterestsSection } from "@/features/me/me-interests-section";
import { MeFollowsSection } from "@/features/me/me-follows-section";
import { MeConsentSection } from "@/features/me/me-consent-section";
import { MeSecuritySection } from "@/features/me/me-security-section";
import { MeAuthenticatorSection, MePasskeysSection } from "@/features/me/me-sign-in-methods-lazy";
import { MeNotificationsSection } from "@/features/me/me-notifications-section";
import { MeConnectedAppsSection, MeLinkedAppsSection } from "@/features/me/me-apps-lazy";
import { MeDataExportSection, MeDeleteAccountSection } from "@/features/me/me-account-end-lazy";
import { MeSectionError } from "@/features/me/me-section-states";
import { LazyMeMailSection } from "@/features/spambank/me-mail-lazy";
import { getMailboxStatus } from "@/features/spambank/spambank-data";
import { MeGodGroupSection } from "@/features/me/me-god-group-lazy";
import { getGodConsentStatus } from "@/features/god-notice/god-notice-data";
import { AvatarCard } from "@/features/avatar/avatar-card-lazy";
import { getAvatar } from "@/features/avatar/avatar-data";
import { getAvatarInbox } from "@/features/avatar/inbox/avatar-inbox-data";

/**
 * `/me` (TASKS.md 6.7.a), replacing the Phase U placeholder wholesale — see
 * this ticket's report for why nothing of the old file survives. A Server
 * Component per docs/13b section 8: every read below is a real `apiFetch`
 * round trip run in parallel (`apiFetch` never throws — a failed call is
 * an `ApiResult.error`, not a rejection — so a plain `Promise.all` is
 * enough), and each section gets its OWN `ApiResult` rather than one
 * `Promise.all().catch()` for the whole page, so one dead endpoint
 * degrades only its own section (`MeSectionError`) instead of blanking
 * every other control on the page.
 *
 * Password change, delete-account and log out do not depend on any of
 * these reads, so they render unconditionally.
 */
export default async function MePage() {
  const t = await getTranslations("me");
  const tAvatar = await getTranslations("avatar");
  const tLevels = await getTranslations("profileLevels");
  const [
    profile,
    consents,
    interests,
    follows,
    notificationPreferences,
    autoplay,
    linkedApps,
    connectedApps,
    signInMethods,
    god,
    avatar,
    avatarInbox,
    levels,
  ] = await Promise.all([
    getMeProfile(),
    listConsents(),
    listInterests(),
    listFollows(),
    getNotificationPreferences(),
    getAutoplaySetting(),
    listLinkedApps(),
    listConnectedApps(),
    getSignInMethods(),
    getGodConsentStatus(),
    getAvatar(),
    getAvatarInbox(),
    getMyLevels(),
  ]);

  // F116: "my area" and the mail settings are only asked for once the profile has read.
  const area = profile.ok ? await getViewerArea() : null;
  // Spambank mail settings: only where the feature is on (the API says so).
  const mailbox = profile.ok ? await getMailboxStatus() : null;
  const mailSection =
    mailbox?.ok === true &&
    mailbox.data.available &&
    (mailbox.data.state === "on" || mailbox.data.state === "off") ? (
      <LazyMeMailSection
        address={mailbox.data.state === "on" ? (mailbox.data.address ?? null) : null}
        quota={mailbox.data.quota}
      />
    ) : null;

  return (
    <PageContainer width="narrow">
      <div className="flex flex-col gap-8 py-6">
        <PageHeader
          title={t("page.heading")}
          description={t("page.intro")}
          actions={<LogoutButton label={t("logout.cta")} />}
        />

        {avatar.ok ? (
          <AvatarCard
            initialAvatar={avatar.data}
            inbox={
              avatarInbox.ok && avatarInbox.data.available
                ? { unread: avatarInbox.data.unread }
                : null
            }
          />
        ) : (
          <MeSectionError title={tAvatar("heading")} error={avatar.error} />
        )}

        {profile.ok ? (
          <>
            <MeProfileSection profile={profile.data.profile} />
            {profile.data.email && profile.data.emailVerified !== undefined ? (
              <MeEmailVerificationSection
                email={profile.data.email}
                verified={profile.data.emailVerified}
              />
            ) : null}
            <MeLanguageSection displayLocale={profile.data.profile.displayLocale} />
          </>
        ) : (
          <MeSectionError title={t("profile.heading")} error={profile.error} />
        )}

        <MeThemeSection initialTheme={await readThemeCookie()} />
        {autoplay.ok ? (
          <MeAutoplaySection initialAutoplay={autoplay.data.autoplay} />
        ) : (
          <MeSectionError title={t("autoplay.heading")} error={autoplay.error} />
        )}

        {area === null ? null : area.ok ? (
          <MeAreaSection initialArea={area.data.area} />
        ) : (
          <MeSectionError title={t("area.heading")} error={area.error} />
        )}

        {mailSection}

        {levels.ok ? (
          <MeLevelsSection initialProfile={levels.data} />
        ) : (
          <MeSectionError title={tLevels("levels.heading")} error={levels.error} />
        )}

        <MeRedeemSection />

        {interests.ok ? (
          <MeInterestsSection initialNodeIds={interests.data.nodeIds} />
        ) : (
          <MeSectionError title={t("interests.heading")} error={interests.error} />
        )}

        {follows.ok ? (
          <MeFollowsSection initialFollows={follows.data.follows} />
        ) : (
          <MeSectionError title={t("follows.heading")} error={follows.error} />
        )}

        {consents.ok ? (
          <MeConsentSection initialConsents={consents.data.consents} />
        ) : (
          <MeSectionError title={t("consent.heading")} error={consents.error} />
        )}

        {god.ok ? (
          <MeGodGroupSection initialStatus={god.data} />
        ) : (
          <MeSectionError title={t("godGroup.heading")} error={god.error} />
        )}

        <MeSecuritySection />
        {signInMethods.ok ? (
          <>
            <MePasskeysSection
              initialPasskeys={signInMethods.data.passkeys}
              appCodeAvailable={
                signInMethods.data.authenticatorApp.enabled &&
                signInMethods.data.authenticatorApp.available
              }
            />
            <MeAuthenticatorSection
              enabled={signInMethods.data.authenticatorApp.enabled}
              available={signInMethods.data.authenticatorApp.available}
              hasPasskeys={signInMethods.data.passkeys.length > 0}
            />
          </>
        ) : (
          <MeSectionError title={t("signInMethods.heading")} error={signInMethods.error} />
        )}

        {notificationPreferences.ok ? (
          <MeNotificationsSection initialPreferences={notificationPreferences.data.preferences} />
        ) : (
          <MeSectionError
            title={t("notifications.heading")}
            error={notificationPreferences.error}
          />
        )}

        {connectedApps.ok ? (
          <MeConnectedAppsSection initialApps={connectedApps.data.connectedApps} />
        ) : (
          <MeSectionError title={t("connectedApps.heading")} error={connectedApps.error} />
        )}
        {linkedApps.ok ? (
          <MeLinkedAppsSection initialLinkedApps={linkedApps.data.linkedApps} />
        ) : (
          <MeSectionError title={t("linkedApps.heading")} error={linkedApps.error} />
        )}
        <MeDataExportSection />
        <MeDeleteAccountSection inGod={god.ok ? god.data.inGod : null} />
      </div>
    </PageContainer>
  );
}
