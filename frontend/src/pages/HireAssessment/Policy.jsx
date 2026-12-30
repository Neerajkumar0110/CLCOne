import { useLocation } from 'react-router-dom';
import { PortalBg, PortalTop, usePortalFont, useTitle } from './shared';

// /assessment/privacy and /assessment/terms — what the portal actually does
// with a student's data, linked from the consent box and every email footer.
export default function Policy() {
  usePortalFont();
  const terms = useLocation().pathname.endsWith('/terms');
  useTitle(terms ? 'Terms of the aptitude test' : 'Privacy policy');
  return (
    <div className="hp hpr hpx hpx-doc">
      <PortalBg />
      <PortalTop />
      <main className="hp-card lg hp-doc">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a className={`hp-tab${!terms ? ' on' : ''}`} href="/assessment/privacy" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }} aria-current={!terms ? 'page' : undefined}>
            Privacy policy
          </a>
          <a className={`hp-tab${terms ? ' on' : ''}`} href="/assessment/terms" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }} aria-current={terms ? 'page' : undefined}>
            Terms of the aptitude test
          </a>
        </div>
        {terms ? (
          <>
            <h1 style={{ fontSize: 28, lineHeight: '36px', fontWeight: 800, color: '#0F172A' }}>Terms of the aptitude test</h1>
            <ul>
              <li>The aptitude test is taken once, in one sitting, on a laptop or desktop computer. Your link is personal — do not share it.</li>
              <li>The timer is kept by our server. It starts when you press Start Aptitude Test and keeps running even if you close or refresh the page. When the time is up, your saved answers are submitted automatically.</li>
              <li>Answer every question yourself. Help from another person, another device, a website or an AI tool is not allowed.</li>
              <li>Camera, microphone and entire-screen sharing must stay on until you submit.</li>
              <li><b>These end the aptitude test at once:</b> switching to another tab or window, turning off the camera or screen sharing, another person or a phone on camera, and continuous talking or loud sound.</li>
              <li><b>These are warnings, and the third warning ends the aptitude test:</b> clicking outside the aptitude test window, leaving full screen, turning off the microphone, your face not visible on camera, copy / paste attempts and opening the browser developer tools.</li>
              <li>Every event is recorded with the time, the question number, a camera photo and a screenshot of your screen.</li>
              <li>When the aptitude test is ended, it counts as the use of unfair means: the attempt is used and you are not eligible for this hiring round. The reason, the camera photo and the screenshot are emailed to you, and you can reply within 48 hours if you believe it was a mistake. Our team reviews the recorded evidence.</li>
              <li>Your score is the marks for correct answers. Unanswered and incorrect answers get no marks. Scoring at or above the eligibility mark makes you eligible for the next hiring stage; it is not an offer of employment.</li>
              <li>After you submit you can see your result and the correct answers. Your answers can’t be changed after submitting.</li>
            </ul>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 28, lineHeight: '36px', fontWeight: 800, color: '#0F172A' }}>Privacy policy</h1>
            <h2>What we collect</h2>
            <ul>
              <li>The details you enter when you register: name, email, mobile number, date of birth, gender, college and course details, city and state, LinkedIn and GitHub links, and your resume.</li>
              <li>Your answers, your score and the time you took.</li>
              <li>Proctoring events: the type of event (for example a tab switch), the time, the question number and how long it lasted, with a camera photo and a screenshot of your screen taken at that moment.</li>
              <li>Basic device details from the system check: browser, operating system and screen size.</li>
            </ul>
            <h2>Camera, microphone and screen</h2>
            <p>Your shared screen is recorded as a video from the moment you share it until the aptitude test is over, and our hiring team reviews that recording. No sound is recorded, and your camera and microphone are only checked inside your own browser, not recorded. When a rule is broken, one camera photo and one screenshot of your screen are also taken and saved with that event. If the aptitude test is ended, they are emailed to you.</p>
            <h2>How we use it</h2>
            <ul>
              <li>To run and score the aptitude test and to email you your link and your result.</li>
              <li>For our recruitment team to review your application and contact you about the next stage.</li>
              <li>If you score below the eligibility mark, to tell you about our learning and career programme. You can unsubscribe from that email at any time.</li>
            </ul>
            <h2>Who can see it</h2>
            <p>Only our recruitment and HR team. We do not sell your data. Your resume is stored privately and is opened only by that team.</p>
            <h2>Your choices</h2>
            <p>To see, correct or delete your details, reply to any email you received from us about the aptitude test.</p>
          </>
        )}
      </main>
    </div>
  );
}
