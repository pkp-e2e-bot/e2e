<?php
/**
 * pkp-e2e review probe for pkp/pkp-lib#13993 (not shipped anywhere), for a submission whose title
 * starts with "PROBE":
 * - round 2: what the submission wizard shows for an error that Submission::validateSubmit adds under
 *   the key of a plugin's own section ("buiCustom"), as submissionWizardNewSection's README suggested;
 * - round 3: a section whose component does not declare the `errors` prop the wizard now passes to
 *   plugin components (a core component, PkpNotification), to read what the prop does to it.
 */
namespace APP\plugins\generic\probeSectionError;

use APP\core\Application;
use APP\template\TemplateManager;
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
                if ($this->isProbe($submission)) {
                    $errors['buiCustom'] = ['PROBE: the custom section is incomplete.'];
                }
                return Hook::CONTINUE;
            });
            Hook::add('TemplateManager::display', function (string $hookName, array $args): bool {
                $templateMgr = $args[0]; /** @var TemplateManager $templateMgr */
                if ($args[1] !== 'submission/wizard.tpl') {
                    return Hook::CONTINUE;
                }
                $submission = Application::get()->getRequest()->getRouter()->getHandler()
                    ->getAuthorizedContextObject(Application::ASSOC_TYPE_SUBMISSION);
                if (!$this->isProbe($submission)) {
                    return Hook::CONTINUE;
                }
                $steps = $templateMgr->getState('steps');
                foreach ($steps as &$step) {
                    if ($step['id'] === 'files') {
                        $step['sections'][] = [
                            'id' => 'probeFallthrough',
                            'name' => 'Probe fallthrough',
                            'description' => '',
                            'component' => 'PkpNotification',
                            'props' => ['type' => 'warning'],
                        ];
                    }
                }
                unset($step);
                $templateMgr->setState(['steps' => $steps]);
                return Hook::CONTINUE;
            });
        }
        return true;
    }

    protected function isProbe($submission): bool
    {
        $title = (string) $submission?->getCurrentPublication()?->getLocalizedTitle($submission->getData('locale'));
        return str_starts_with($title, 'PROBE');
    }

    public function getDisplayName() { return 'Probe section error'; }
    public function getDescription() { return 'pkp-e2e review probe'; }
}
