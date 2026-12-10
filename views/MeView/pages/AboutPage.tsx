/** 關於糖友導航 — the reference AboutView: app card, three documents, version. */
import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Code, FileText, Info } from 'lucide-react';
import { PageLayer, useNestedBack } from './PageLayer';
import { Disclaimer } from '../../../components/Layout';
import { ABOUT_DOCUMENTS, APP_VERSION, type AboutDocument } from './aboutContent';

const LINKS: { id: AboutDocument; icon: typeof Info }[] = [
    { id: 'app', icon: Info },
    { id: 'terms', icon: FileText },
    { id: 'notes', icon: Code },
];

export function SubPageHeader({ title, onBack }: { title: string; onBack: () => void }) {
    return (
        <header className="ds-ref-subheader">
            <div className="ds-ref-subheader-row">
                <button type="button" aria-label="返回" className="ds-ref-subheader-back" onClick={onBack} data-verify="page-back">
                    <ChevronLeft width={24} height={24} aria-hidden="true" />
                </button>
                <h1 className="ds-ref-subheader-title hm-cardtitle" tabIndex={-1}>{title}</h1>
            </div>
        </header>
    );
}

export function AboutPage({ onClose }: { onClose: () => void }) {
    const [doc, setDoc] = useState<AboutDocument | null>(null);
    const previous = useRef<AboutDocument | null>(null);
    const scope = useRef<HTMLDivElement>(null);
    const versionTapRef = useRef<{ count: number; lastMs: number }>({ count: 0, lastMs: 0 });
    const content = doc ? ABOUT_DOCUMENTS[doc] : null;
    const closeDoc = useNestedBack(doc !== null, () => setDoc(null));

    const handleVersionTap = () => {
        const now = Date.now();
        const prev = versionTapRef.current;
        const count = now - prev.lastMs < 2500 ? prev.count + 1 : 1;
        versionTapRef.current = { count, lastMs: now };
        if (count >= 5) {
            versionTapRef.current = { count: 0, lastMs: 0 };
            window.dispatchEvent(new CustomEvent('open-review-packet', { detail: 'ALL' }));
        }
    };

    useLayoutEffect(() => {
        scope.current?.scrollTo({ top: 0 });
        if (doc || !previous.current) scope.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
        else scope.current?.querySelector<HTMLElement>(`[data-about-link="${previous.current}"]`)?.focus({ preventScroll: true });
        previous.current = doc;
    }, [doc]);

    return (
        <PageLayer onClose={onClose} label="關於糖友導航" className="profile-scope about-scope ds-about-page">
            {({ back }) => (
                <div ref={scope} className="ds-ref-page-scroll">
                    <div className="about-header">
                        <SubPageHeader title={content?.title ?? '關於'} onBack={() => (doc ? closeDoc() : back())} />
                    </div>
                    <div className="about-content">
                        {content ? (
                            <article className="profile-section about-document" aria-label={content.title}>
                                <p className="about-intro">{content.intro}{doc === 'notes' && ` · ${APP_VERSION}`}</p>
                                {content.sections.map((s) => (
                                    <section key={s.title}>
                                        <h2 className="profile-label">{s.title}</h2>
                                        <p>{s.text}</p>
                                    </section>
                                ))}
                            </article>
                        ) : (
                            <>
                                <section className="profile-identity about-identity" aria-label="應用程式資料">
                                    <span className="profile-directory-icon" aria-hidden="true"><Info width={32} height={32} strokeWidth={1.8} /></span>
                                    <div>
                                        <h2 className="profile-name">糖友導航</h2>
                                        <p className="profile-help">DiaGuide HK</p>
                                    </div>
                                </section>
                                <div className="profile-directory about-directory" aria-label="關於糖友導航">
                                    {LINKS.map(({ id, icon: Icon }) => (
                                        <button key={id} type="button" data-about-link={id} data-verify={`about-${id}`} className="profile-directory-row" onClick={() => setDoc(id)}>
                                            <span className="profile-directory-icon" aria-hidden="true"><Icon width={26} height={26} strokeWidth={1.8} /></span>
                                            <span className="profile-label">{ABOUT_DOCUMENTS[id].title}</span>
                                            <ChevronRight width={22} height={22} aria-hidden="true" />
                                        </button>
                                    ))}
                                </div>
                                <dl className="profile-section about-metadata">
                                    <div onClick={handleVersionTap}><dt>版本</dt><dd>{APP_VERSION}</dd></div>
                                    <div><dt>開發者團隊</dt><dd></dd></div>
                                </dl>
                                {/* O3: the locked disclaimer, visible here (the shell footer is hidden on every tab). */}
                                <Disclaimer className="about-disclaimer" />
                            </>
                        )}
                    </div>
                </div>
            )}
        </PageLayer>
    );
}
