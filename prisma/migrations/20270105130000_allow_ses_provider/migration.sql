-- The SES provider was added without widening these checks, so saving SES settings failed.
ALTER TABLE "auth_email_settings" DROP CONSTRAINT "auth_email_settings_provider";
ALTER TABLE "auth_email_settings" ADD CONSTRAINT "auth_email_settings_provider" CHECK ("provider" IN ('resend', 'smtp', 'ses'));

ALTER TABLE "newsletter_email_settings" DROP CONSTRAINT "newsletter_email_settings_provider";
ALTER TABLE "newsletter_email_settings" ADD CONSTRAINT "newsletter_email_settings_provider" CHECK ("provider" IN ('sendgrid', 'resend', 'smtp', 'ses'));
