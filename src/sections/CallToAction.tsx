import { Button } from '../components/ui/Button'
import sectionGraphic from '../assets/section-graphic.svg'
import styles from './CallToAction.module.scss'
import { RequestApiKeyLink } from '../components/request-api-key/RequestApiKeyLink'

export const CallToAction = () => (
  <section className={styles.outer}>
    <div className={styles.gridOuter}>
      <div className={styles.grid}>

        {/* Left cell */}
        <div className={styles.cell}>
          <div className={styles.inner}>
            <span className={styles.label}>Start Now</span>
            <h2 className={styles.heading}>Ready to get started?</h2>
            <p className={styles.subtitle}>Join developers building the future of Web3 with Resolvio</p>
            <div className={styles.actions}>
              <a href="#playground"><Button size="sm">Try Now</Button></a>
              <a href="#docs"><Button size="sm" variant="secondary">Read the Docs</Button></a>
              <RequestApiKeyLink><Button size="sm" variant="outline">Request an API key</Button></RequestApiKeyLink>
            </div>
          </div>
        </div>

        {/* Right cell */}
        <div className={styles.cell}>
          <div className={styles.graphicWrap}>
            <img src={sectionGraphic} alt="" className={styles.graphic} />
          </div>
        </div>

      </div>
    </div>
  </section>
)
