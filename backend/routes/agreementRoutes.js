const express = require("express");
const router = express.Router();
const fs = require("fs");
const crypto = require("crypto");

const db = require("../db");
const generateAgreementPDF = require("../pdf/generateAgreementPDF");
const sendAgreementEmail = require("../email/sendAgreementEmail");

// Generate a unique Tracking ID
function generateTrackingId() {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const uniqueCode = crypto.randomBytes(4).toString("hex").toUpperCase();

  return `MKT-${date}-${uniqueCode}`;
}

// Submit agreement
router.post("/submit-agreement", async (req, res) => {
  let pdfPath = null;
  let trackingId = null;
  let agreementSaved = false;

  try {
    const formData =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};

    console.log("AGREEMENT SUBMISSION RECEIVED");

    // Validate required fields
    const email =
      typeof formData.email === "string" ? formData.email.trim() : "";
    if (
      !email ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address.",
      });
    }

    if (
      typeof formData.carrierName !== "string" ||
      !formData.carrierName.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Carrier name is required.",
      });
    }

    if (
      typeof formData.paymentMethod !== "string" ||
      !formData.paymentMethod.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment method is required.",
      });
    }

    // Prepare agreement values for persistence.
    const agreementDate =
      formData.agreementDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(formData.agreementDate)
        ? formData.agreementDate
        : null;

    const selectedServices = Array.isArray(formData.selectedServices)
      ? JSON.stringify(formData.selectedServices)
      : JSON.stringify([]);

    // Generate Tracking ID and save agreement in database
    // Retry if a randomly generated Tracking ID already exists.
    let insertResult;
    let attempts = 0;

    while (attempts < 3) {
      trackingId = generateTrackingId();

      try {
        const result = await db.query(
          `INSERT INTO agreements (
            tracking_id,
            agreement_type,
            selected_dispatch,
            agreement_date,
            carrier_name,
            company_name,
            mc_dot,
            phone,
            carrier_type,
            email,
            selected_services,
            payment_method,
            payment_terms_method,
            print_name,
            submission_status,
            deposit_status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
          RETURNING id`,
          [
            trackingId,
            formData.agreementType || null,
            formData.selectedDispatch || null,
            agreementDate,
            formData.carrierName.trim(),
            formData.companyName || null,
            formData.mcDot || null,
            formData.phone || null,
            formData.carrierType || null,
            email,
            selectedServices,
            formData.paymentMethod,
            formData.paymentTermsMethod || null,
            formData.printName || null,
            "processing",
            "pending",
          ]
        );

        insertResult = result.rows[0];
        agreementSaved = true;
        break;
      } catch (error) {
        if (error.code === "23505" && attempts < 2) {
          attempts++;
          continue;
        }

        throw error;
      }
    }

    if (!insertResult || !agreementSaved) {
      throw new Error("Could not save the agreement in the database.");
    }

    console.log("AGREEMENT SAVED. TRACKING ID:", trackingId);

    let emailSent = false;
    try {
      pdfPath = await generateAgreementPDF({
        ...formData,
        trackingId,
      });

      if (!pdfPath || !fs.existsSync(pdfPath)) {
        throw new Error("Agreement PDF could not be generated.");
      }

      const delivery = await sendAgreementEmail(email, pdfPath, {
        ...formData,
        trackingId,
      });
      emailSent = delivery.carrierEmailSent;
      const companyEmailSent = delivery.companyEmailSent;

      await db.query(
        `UPDATE agreements
        SET submission_status = $1
        WHERE tracking_id = $2`,
        [emailSent && companyEmailSent ? "submitted" : "processing_failed", trackingId]
      );

      return res.status(201).json({
        success: true,
        message:
          emailSent && companyEmailSent
            ? "Agreement submitted successfully."
            : emailSent
              ? "Agreement submitted and confirmation sent to you, but the company notification could not be delivered."
              : companyEmailSent
                ? "Agreement submitted and sent to the company, but your confirmation email could not be delivered."
                : "Agreement submitted, but neither confirmation email could be delivered.",
        trackingId,
        emailSent,
        companyEmailSent,
      });
    } catch (error) {
      console.error(
        "AGREEMENT FOLLOW-UP PROCESSING ERROR:",
        error.code || error.name,
        error.message,
      );

      try {
          await db.query(
          `UPDATE agreements
            SET submission_status = $1
            WHERE tracking_id = $2`,
          ["processing_failed", trackingId]
        );
      } catch (dbError) {
        console.error(
          "DATABASE STATUS UPDATE ERROR:",
          dbError.code || dbError.name,
        );
      }

      return res.status(201).json({
        success: true,
        message: emailSent
          ? "Agreement saved and confirmation email sent, but its final processing status could not be updated. Please keep your Tracking ID."
          : "Agreement saved successfully, but the confirmation email could not be sent. Please keep your Tracking ID and contact support if needed.",
        trackingId,
        emailSent,
      });
    }
  } catch (error) {
    console.error(
      "AGREEMENT SUBMISSION ERROR:",
      error.code || error.name,
      error.message,
    );

    // Keep the saved record and mark it if PDF/email processing fails
    if (agreementSaved && trackingId) {
      try {
          await db.query(
          `UPDATE agreements
            SET submission_status = $1
            WHERE tracking_id = $2`,
          ["processing_failed", trackingId]
        );
      } catch (dbError) {
        console.error(
          "DATABASE STATUS UPDATE ERROR:",
          dbError.code || dbError.name,
        );
      }
    }

    if (agreementSaved && trackingId) {
      return res.status(201).json({
        success: true,
        message:
          "Agreement saved successfully, but follow-up processing did not complete. Please keep your Tracking ID and contact support if needed.",
        trackingId,
        emailSent: false,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Your agreement could not be saved. Please try again later or contact support.",
      ...(trackingId ? { trackingId } : {}),
    });
  } finally {
    // Delete temporary PDF after processing
    if (pdfPath && fs.existsSync(pdfPath)) {
      try {
        fs.unlinkSync(pdfPath);
        console.log("TEMPORARY PDF DELETED");
      } catch (cleanupError) {
        console.error(
          "PDF CLEANUP ERROR:",
          cleanupError.code || cleanupError.name,
        );
      }
    }
  }
});

module.exports = router;
