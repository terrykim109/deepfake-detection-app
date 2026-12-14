import React from 'react'
import { PublicNav } from '../components/PublicNav'
import { Card, PageHeader } from '../components/ui'
import { teamInitials } from '../content/teamInitials'
import type { AboutContent } from '../content/types'

export const AboutView: React.FC<{
  content: AboutContent
  previewBanner?: string
  /* 'public' = landing-page presentation (default, also used by admin
     preview); 'app' = authenticated in-app presentation, same content. */
  variant?: 'public' | 'app'
}> = ({ content, previewBanner, variant = 'public' }) => {
  const renderTeam = (cls: {
    list: string
    card: string
    photo: string
    avatar: string
    meta: string
    name: string
    role: string
  }) => (
    <ul className={cls.list}>
      {content.team.map((member) => (
        <li key={member.id}>
          <Card as="article" padding="sm" className={cls.card}>
            {member.photoSrc ? (
              <img className={cls.photo} src={member.photoSrc} alt="" width={64} height={64} />
            ) : (
              <span className={cls.avatar} aria-hidden="true">
                {teamInitials(member.name)}
              </span>
            )}
            <div className={cls.meta}>
              <h3 className={cls.name}>{member.name}</h3>
              {member.role ? <p className={cls.role}>{member.role}</p> : null}
              {member.contribution ? <p className={cls.role}>{member.contribution}</p> : null}
            </div>
          </Card>
        </li>
      ))}
    </ul>
  )

  if (variant === 'app') {
    return (
      <div className="app-about">
        {content.introVisible ? (
          <PageHeader title={content.introHeading} subtitle={content.introDescription} />
        ) : (
          <PageHeader title="About" />
        )}

        {content.purposeVisible ? (
          <section className="app-about-section" aria-labelledby="app-about-purpose-title">
            <h2 id="app-about-purpose-title" className="app-about-section__title">
              {content.purposeHeading}
            </h2>
            <p className="app-about-section__body">{content.purposeDescription}</p>
          </section>
        ) : null}

        {content.accessVisible ? (
          <section className="app-about-section" aria-labelledby="app-about-access-title">
            <h2 id="app-about-access-title" className="app-about-section__title">
              {content.accessHeading}
            </h2>
            <p className="app-about-section__body">{content.accessDescription}</p>
            {content.accessDescriptionSecondary ? (
              <p className="app-about-section__body">{content.accessDescriptionSecondary}</p>
            ) : null}
          </section>
        ) : null}

        {content.teamVisible ? (
          <section className="app-about-section" aria-labelledby="app-about-team-title">
            <h2 id="app-about-team-title" className="app-about-section__title">
              {content.teamHeading}
            </h2>
            <p className="app-about-section__body">{content.teamDescription}</p>
            {renderTeam({
              list: 'app-about-team',
              card: 'app-about-team__card',
              photo: 'app-about-team__photo',
              avatar: 'app-about-team__avatar',
              meta: 'app-about-team__meta',
              name: 'app-about-team__name',
              role: 'app-about-team__role',
            })}
          </section>
        ) : null}

        <footer className="app-about-fineprint">
          <p>{content.footerDisclaimer}</p>
          <p>{content.footerCopyright}</p>
        </footer>
      </div>
    )
  }

  return (
    <div className="landing about-page">
      {previewBanner ? (
        <div className="content-preview-banner" role="status">
          {previewBanner}
        </div>
      ) : null}
      <PublicNav />

      <main>
        {content.introVisible ? (
          <section className="about-intro" aria-labelledby="about-intro-title">
            <h1 id="about-intro-title" className="about-intro__title">
              {content.introHeading}
            </h1>
            <p className="about-intro__lead">{content.introDescription}</p>
          </section>
        ) : null}

        {content.purposeVisible ? (
          <section className="about-section" aria-labelledby="about-purpose-title">
            <h2 id="about-purpose-title" className="about-section__title">
              {content.purposeHeading}
            </h2>
            <p className="about-section__body">{content.purposeDescription}</p>
          </section>
        ) : null}

        {content.accessVisible ? (
          <section
            className="about-section about-section--access"
            aria-labelledby="about-access-title"
          >
            <h2 id="about-access-title" className="about-section__title">
              {content.accessHeading}
            </h2>
            <p className="about-section__body">{content.accessDescription}</p>
            {content.accessDescriptionSecondary ? (
              <p className="about-section__body">{content.accessDescriptionSecondary}</p>
            ) : null}
          </section>
        ) : null}

        {content.teamVisible ? (
          <section
            className="about-section about-section--team"
            aria-labelledby="about-team-title"
          >
            <h2 id="about-team-title" className="about-section__title">
              {content.teamHeading}
            </h2>
            <p className="about-section__body">{content.teamDescription}</p>
            {renderTeam({
              list: 'about-team',
              card: 'about-team__card',
              photo: 'about-team__photo',
              avatar: 'about-team__avatar',
              meta: 'about-team__meta',
              name: 'about-team__name',
              role: 'about-team__role',
            })}
          </section>
        ) : null}
      </main>

      <footer className="landing-footer">
        <p>{content.footerDisclaimer}</p>
        <p>{content.footerCopyright}</p>
      </footer>
    </div>
  )
}
