const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();

const path = require('path');
const { isPathInside } = require('../../utils/is-path-inside');
const { submitWebsiteLead } = require('../../controllers/corePublicControllers/websiteLead');
const { renderLeadFormPage, leadFormConfig, embedScript } = require('../../controllers/corePublicControllers/leadFormPage');
const { renderDataDeletionPage } = require('../../controllers/corePublicControllers/dataDeletionPage');
const facebookController = require('../../controllers/appControllers/marketing/facebookController/index');
const googleController = require('../../controllers/appControllers/marketing/googleController/index');
const linkedinController = require('../../controllers/appControllers/marketing/linkedinController/index');
const gitController = require('../../controllers/appControllers/operation/gitConnectionController/index');
const vercelController = require('../../controllers/appControllers/operation/vercelConnectionController/index');
const { catchErrors } = require('../../handlers/errorHandlers');

// These three are hit by anonymous website visitors and by Meta's own
// servers — neither carries this app's bearer token, so they live under the
// unauthenticated /public mount instead of /api. Registered before the
// catch-all file-serving route below so they take priority.

const websiteLeadLimiter = rateLimit({ windowMs: 60 * 1000, max: 20 });
router.route('/leads/website').post(websiteLeadLimiter, catchErrors(submitWebsiteLead));

// Detailed enquiry form (education, work, goal) — corePublicControllers/enquiryForm.js
const enquiryForm = require('../../controllers/corePublicControllers/enquiryForm');
router.route('/leads/enquiry').post(websiteLeadLimiter, catchErrors(enquiryForm.submitEnquiry));
router.route('/enquiry').get(catchErrors(enquiryForm.renderEnquiryPage));

// WhatsApp "Just Call Now" (no-response message) — corePublicControllers/callNow.js
const callNow = require('../../controllers/corePublicControllers/callNow');
const callNowLimiter = rateLimit({ windowMs: 60 * 1000, max: 10 });
router.route('/call-now/:token').get(catchErrors(callNow.renderCallNowPage)).post(callNowLimiter, catchErrors(callNow.submitCallNow));

// Hosted lead-capture landing page (point ad destination URLs here) + its
// field config. Registered before the 3-segment file-serving catch-all
// below so "/lead-form/website/config" isn't swallowed by it.
router.route('/lead-form/embed.js').get(catchErrors(embedScript));
router.route('/lead-form/:platform/config').get(catchErrors(leadFormConfig));
router.route('/lead-form/:platform').get(catchErrors(renderLeadFormPage));
router.route('/lead-form').get(catchErrors(renderLeadFormPage));

// Meta's required "Data Deletion Instructions URL" for the Facebook app.
router.route('/data-deletion').get(renderDataDeletionPage);

const webhookLimiter = rateLimit({ windowMs: 60 * 1000, max: 300 });
router.route('/webhooks/facebook').get(catchErrors(facebookController.verifyWebhook));
router.route('/webhooks/facebook').post(webhookLimiter, catchErrors(facebookController.receiveWebhook));

router.route('/facebook/callback').get(catchErrors(facebookController.callback));

router.route('/google/webhook').post(webhookLimiter, catchErrors(googleController.receiveWebhook));
router.route('/google/callback').get(catchErrors(googleController.callback));

router.route('/linkedin/callback').get(catchErrors(linkedinController.callback));

router.route('/git/callback').get(catchErrors(gitController.callback));

router.route('/vercel/callback').get(catchErrors(vercelController.callback));

// uploads/<folder>/<file>, and one level deeper (uploads/tickets/support/<file>,
// the Support reply + Support request files — 2026-12-04); the same
// inside-public check guards both
function serveFile(req, res) {
  try {
    const { subPath, directory, sub, file } = req.params;

    // Decode each parameter separately
    const decodedSubPath = decodeURIComponent(subPath);
    const decodedDirectory = sub ? path.join(decodeURIComponent(directory), decodeURIComponent(sub)) : decodeURIComponent(directory);
    const decodedFile = decodeURIComponent(file);

    // Define the trusted root directory
    const rootDir = path.join(__dirname, '../../public');

    // Safely join the decoded path segments
    const relativePath = path.join(decodedSubPath, decodedDirectory, decodedFile);
    const absolutePath = path.join(rootDir, relativePath);

    // Check if the resulting path stays inside rootDir
    if (!isPathInside(absolutePath, rootDir)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid filepath',
      });
    }

    return res.sendFile(absolutePath, (error) => {
      // A viewer closing the tab / stopping a recording download mid-stream
      // also lands here (error.code 'ECONNABORTED'), AFTER headers went out.
      // Answering again then throws ERR_HTTP_HEADERS_SENT outside any
      // try/catch and takes the whole process down — on the VPS that is
      // what kept restarting clccrm-api (e.g. 14 Oct 20:46–20:57, mid-class).
      if (error && res.headersSent) return;
      if (error) {
        return res.status(404).json({
          success: false,
          result: null,
          message: 'we could not find : ' + file,
        });
      }
    });
  } catch (error) {
    return res.status(503).json({
      success: false,
      result: null,
      message: error.message,
      error: error,
    });
  }
}
router.route('/:subPath/:directory/:file').get(serveFile);
router.route('/:subPath/:directory/:sub/:file').get(serveFile);

module.exports = router;
