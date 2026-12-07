-- The Korespondensi Intern starter template is printed without the form-code box in the
-- top corner. Letters already written with it drop the box too.
UPDATE documents d
JOIN letter_templates t ON t.id = d.template_id
SET d.form_code = NULL
WHERE t.division_id IS NULL AND t.letter_title = 'KORESPONDENSI INTERN';

UPDATE letter_templates
SET form_code = NULL
WHERE division_id IS NULL AND letter_title = 'KORESPONDENSI INTERN';
