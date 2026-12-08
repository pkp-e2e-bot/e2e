<?php
/**
 * pkp-e2e review probe for pkp/pkp-lib#13993 (not shipped anywhere): what the submission wizard
 * shows for an error that Submission::validateSubmit adds under the key of a plugin's own section
 * (submissionWizardNewSection's "buiCustom"), as that example's README suggests. Only for a
 * submission whose title starts with "PROBE".
 */
namespace APP\plugins\generic\probeSectionError;

use PKP\plugins\GenericPlugin;
use PKP\plugins\Hook;

class ProbeSectionErrorPlugin extends GenericPlugin
{
    public function register($category, $path, $mainContextId = null)
    {
        if (parent::register($category, $path, $mainContextId) && $this->getEnabled($mainContextId)) {
            Hook::add('Submission::validateSubmit', function (string $hookName, array $args): bool {
                $errors = &$args[0];
                $submission = $args[1];
                $title = (string) $submission->getCurrentPublication()->getLocalizedTitle($submission->getData('locale'));
                if (str_starts_with($title, 'PROBE')) {
                    $errors['buiCustom'] = ['PROBE: the custom section is incomplete.'];
                }
                return Hook::CONTINUE;
            });
        }
        return true;
    }
    public function getDisplayName() { return 'Probe section error'; }
    public function getDescription() { return 'pkp-e2e review probe'; }
}
