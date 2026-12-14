<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

namespace tiny_haccgen_extender\external;

defined('MOODLE_INTERNAL') || die();

global $CFG;
require_once($CFG->libdir . '/externallib.php');
require_once($CFG->dirroot . '/course/lib.php');

/**
 * Lists the activities of the course an editor belongs to, for the "Link button" element.
 *
 * @package    tiny_haccgen_extender
 * @copyright  2026, Dynamic Pixel
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
final class course_activities extends \external_api {
    /**
     * Describes the parameters for execute.
     *
     * @return \external_function_parameters
     */
    public static function execute_parameters(): \external_function_parameters {
        return new \external_function_parameters([
            'contextid' => new \external_value(PARAM_INT, 'Context id of the editor'),
        ]);
    }

    /**
     * Describes the return value for execute.
     *
     * @return \external_single_structure
     */
    public static function execute_returns(): \external_single_structure {
        return new \external_single_structure([
            'activities' => new \external_multiple_structure(
                new \external_single_structure([
                    'cmid' => new \external_value(PARAM_INT, 'Course module id'),
                    'name' => new \external_value(PARAM_TEXT, 'Activity name'),
                    'modname' => new \external_value(PARAM_PLUGIN, 'Module type, e.g. quiz'),
                    'modtype' => new \external_value(PARAM_TEXT, 'Module type name, e.g. Quiz'),
                    'section' => new \external_value(PARAM_INT, 'Section number'),
                    'sectionname' => new \external_value(PARAM_TEXT, 'Section name'),
                    'url' => new \external_value(PARAM_URL, 'Activity page URL'),
                    'visible' => new \external_value(PARAM_BOOL, 'Visible to students'),
                ])
            ),
        ]);
    }

    /**
     * Returns the activities that have their own page, in course order.
     *
     * The list is empty when the editor is not inside a course (for example on the dashboard).
     * Only users who can manage activities in the course get the list.
     *
     * @param int $contextid Context id of the editor.
     * @return array
     */
    public static function execute(int $contextid): array {
        ['contextid' => $contextid] = self::validate_parameters(self::execute_parameters(), [
            'contextid' => $contextid,
        ]);

        $context = \context::instance_by_id($contextid, IGNORE_MISSING);
        if (!$context) {
            return ['activities' => []];
        }
        $coursecontext = $context->get_course_context(false);
        if (!$coursecontext || (int)$coursecontext->instanceid === SITEID) {
            return ['activities' => []];
        }

        self::validate_context($coursecontext);
        require_capability('tiny/haccgen_extender:use', $coursecontext);
        require_capability('moodle/course:manageactivities', $coursecontext);

        $course = get_course($coursecontext->instanceid);
        $modinfo = get_fast_modinfo($course);
        $modtypes = [];
        $activities = [];

        foreach ($modinfo->get_section_info_all() as $section) {
            if (!$section->uservisible || empty($modinfo->sections[$section->section])) {
                continue;
            }
            $sectionname = get_section_name($course, $section);
            foreach ($modinfo->sections[$section->section] as $cmid) {
                $cm = $modinfo->get_cm($cmid);
                // Labels and similar have no page of their own, so they cannot be linked to.
                if (!$cm->uservisible || $cm->deletioninprogress || empty($cm->url)) {
                    continue;
                }
                if (!isset($modtypes[$cm->modname])) {
                    $modtypes[$cm->modname] = get_string('modulename', $cm->modname);
                }
                $activities[] = [
                    'cmid' => (int)$cm->id,
                    'name' => $cm->get_formatted_name(),
                    'modname' => $cm->modname,
                    'modtype' => $modtypes[$cm->modname],
                    'section' => (int)$section->section,
                    'sectionname' => $sectionname,
                    'url' => $cm->url->out(false),
                    'visible' => (bool)$cm->visible,
                ];
            }
        }

        return ['activities' => $activities];
    }
}
