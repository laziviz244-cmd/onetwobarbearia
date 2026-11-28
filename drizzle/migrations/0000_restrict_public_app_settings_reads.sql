DROP POLICY "Public can read app_settings" ON public.app_settings;
CREATE POLICY "Public can read business hours"
ON public.app_settings
FOR SELECT
TO anon, authenticated
USING (key = 'business_hours');