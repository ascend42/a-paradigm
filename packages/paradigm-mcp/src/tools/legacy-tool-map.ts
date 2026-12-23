/**
 * Legacy tool map: the pre-7.13 per-op tool names and the family op each became.
 *
 *   - family op:  { tool: 'paradigm_lore', op: 'record' }  → paradigm_lore({ op: 'record', ... })
 *   - anchor:     { tool: 'paradigm_search' }              → name unchanged
 *   - folded:     { tool: 'paradigm_status', args: { check: 'plugins' } }
 *
 * 9.0: the old names are no longer callable. A call to one returns an error
 * that names the family form (tools/index.ts resolveToolCall). What remains of
 * this table is internal and one-way:
 *   - it is the list of ops each family has, and the key each handler,
 *     breadcrumb and toolsCalled entry is recorded under (#tool-family);
 *   - `paradigm migrate` (legacy-tool-rewrite.ts) and the `paradigm doctor`
 *     legacy-name row use it to find and rewrite old names in instruction
 *     files, habits and permission lists.
 * REMOVED_TOOL_MAP holds the names 9.0 removed: whole families, and single ops
 * of a family that stays.
 *
 * NO runtime imports — keep this file parseable/importable standalone.
 */

export interface LegacyToolTarget {
  /** 7.13 tool name (family or anchor) */
  tool: string;
  /** Family op; absent for anchors */
  op?: string;
  /** Fixed args an anchor needs to reproduce the folded legacy tool */
  args?: Record<string, string>;
}

export const LEGACY_TOOL_MAP: Record<string, LegacyToolTarget> = {
  paradigm_agent_activate: { tool: 'paradigm_agent', op: 'activate' },
  paradigm_agent_bench: { tool: 'paradigm_agent', op: 'bench' },
  paradigm_agent_get: { tool: 'paradigm_agent', op: 'get' },
  paradigm_agent_list: { tool: 'paradigm_agent', op: 'list' },
  paradigm_agent_prompt: { tool: 'paradigm_agent', op: 'prompt' },
  paradigm_ambient_events: { tool: 'paradigm_ambient', op: 'events' },
  paradigm_arch_diagram: { tool: 'paradigm_graph', op: 'arch_diagram' },
  paradigm_arch_status: { tool: 'paradigm_graph', op: 'arch_status' },
  paradigm_aspect_check: { tool: 'paradigm_aspect', op: 'check' },
  paradigm_aspect_confirm: { tool: 'paradigm_aspect', op: 'confirm' },
  paradigm_aspect_drift: { tool: 'paradigm_aspect', op: 'drift' },
  paradigm_aspect_get: { tool: 'paradigm_aspect', op: 'get' },
  paradigm_aspect_graph: { tool: 'paradigm_aspect', op: 'graph' },
  paradigm_aspect_heatmap: { tool: 'paradigm_aspect', op: 'heatmap' },
  paradigm_aspect_search: { tool: 'paradigm_aspect', op: 'search' },
  paradigm_aspect_suggest_scan: { tool: 'paradigm_aspect', op: 'suggest_scan' },
  paradigm_authority_claim: { tool: 'paradigm_authority', op: 'claim' },
  paradigm_authority_release: { tool: 'paradigm_authority', op: 'release' },
  paradigm_brain_search: { tool: 'paradigm_brain', op: 'search' },
  paradigm_brain_stale: { tool: 'paradigm_brain', op: 'stale' },
  paradigm_brain_status: { tool: 'paradigm_brain', op: 'status' },
  paradigm_captain_board: { tool: 'paradigm_captain', op: 'board' },
  paradigm_captain_brief: { tool: 'paradigm_captain', op: 'brief' },
  paradigm_captain_debrief: { tool: 'paradigm_captain', op: 'debrief' },
  paradigm_classroom_promote: { tool: 'paradigm_classroom', op: 'promote' },
  paradigm_classroom_status: { tool: 'paradigm_classroom', op: 'status' },
  paradigm_compliance_promote: { tool: 'paradigm_compliance', op: 'promote' },
  paradigm_conductor_list: { tool: 'paradigm_conductor', op: 'list' },
  paradigm_conductor_register: { tool: 'paradigm_conductor', op: 'register' },
  paradigm_conductor_unregister: { tool: 'paradigm_conductor', op: 'unregister' },
  paradigm_context_check: { tool: 'paradigm_session', op: 'context_check' },
  paradigm_context_compose: { tool: 'paradigm_ambient', op: 'compose' },
  paradigm_decision_record: { tool: 'paradigm_decision', op: 'record' },
  paradigm_decision_search: { tool: 'paradigm_decision', op: 'search' },
  paradigm_docs_manifest: { tool: 'paradigm_docs', op: 'manifest' },
  paradigm_docs_page: { tool: 'paradigm_docs', op: 'page' },
  paradigm_docs_search: { tool: 'paradigm_docs', op: 'search' },
  paradigm_enforcement_configure: { tool: 'paradigm_compliance', op: 'enforcement_configure' },
  paradigm_flow_check: { tool: 'paradigm_flow', op: 'check' },
  paradigm_flows_affected: { tool: 'paradigm_flow', op: 'affected' },
  paradigm_gates_for_route: { tool: 'paradigm_gates_for_route' },
  paradigm_graph_generate: { tool: 'paradigm_graph', op: 'generate' },
  paradigm_graph_slice: { tool: 'paradigm_graph', op: 'slice' },
  paradigm_habits_add: { tool: 'paradigm_habits', op: 'add' },
  paradigm_habits_check: { tool: 'paradigm_habits', op: 'check' },
  paradigm_habits_edit: { tool: 'paradigm_habits', op: 'edit' },
  paradigm_habits_list: { tool: 'paradigm_habits', op: 'list' },
  paradigm_habits_remove: { tool: 'paradigm_habits', op: 'remove' },
  paradigm_habits_status: { tool: 'paradigm_habits', op: 'status' },
  paradigm_handoff_prepare: { tool: 'paradigm_session', op: 'handoff_prepare' },
  paradigm_history_context: { tool: 'paradigm_history', op: 'context' },
  paradigm_history_fragility: { tool: 'paradigm_history', op: 'fragility' },
  paradigm_history_record: { tool: 'paradigm_history', op: 'record' },
  paradigm_history_validate: { tool: 'paradigm_history', op: 'validate' },
  paradigm_journal_record: { tool: 'paradigm_journal', op: 'record' },
  paradigm_journal_search: { tool: 'paradigm_journal', op: 'search' },
  paradigm_loop_create: { tool: 'paradigm_loop', op: 'create' },
  paradigm_loop_get: { tool: 'paradigm_loop', op: 'get' },
  paradigm_loop_list: { tool: 'paradigm_loop', op: 'list' },
  paradigm_loop_update: { tool: 'paradigm_loop', op: 'update' },
  paradigm_loop_validate: { tool: 'paradigm_loop', op: 'validate' },
  paradigm_loop_run: { tool: 'paradigm_loop', op: 'run' },
  paradigm_loop_pause: { tool: 'paradigm_loop', op: 'pause' },
  paradigm_loop_resume: { tool: 'paradigm_loop', op: 'resume' },
  paradigm_loop_delete: { tool: 'paradigm_loop', op: 'delete' },
  paradigm_loop_runs: { tool: 'paradigm_loop', op: 'runs' },
  paradigm_loop_logs: { tool: 'paradigm_loop', op: 'logs' },
  paradigm_loop_trust_status: { tool: 'paradigm_loop', op: 'trust_status' },
  paradigm_lore_assess: { tool: 'paradigm_lore', op: 'assess' },
  paradigm_lore_calibration: { tool: 'paradigm_lore', op: 'calibration' },
  paradigm_lore_delete: { tool: 'paradigm_lore', op: 'delete' },
  paradigm_lore_get: { tool: 'paradigm_lore', op: 'get' },
  paradigm_lore_record: { tool: 'paradigm_lore', op: 'record' },
  paradigm_lore_search: { tool: 'paradigm_lore', op: 'search' },
  paradigm_lore_timeline: { tool: 'paradigm_lore', op: 'timeline' },
  paradigm_lore_update: { tool: 'paradigm_lore', op: 'update' },
  paradigm_migrate_apply: { tool: 'paradigm_migrate', op: 'apply' },
  paradigm_migrate_status: { tool: 'paradigm_migrate', op: 'status' },
  paradigm_navigate: { tool: 'paradigm_navigate' },
  paradigm_notebook_add: { tool: 'paradigm_notebook', op: 'add' },
  paradigm_notebook_search: { tool: 'paradigm_notebook', op: 'search' },
  paradigm_orchestrate_inline: { tool: 'paradigm_orchestrate_inline' },
  paradigm_persona_add_step: { tool: 'paradigm_persona', op: 'add_step' },
  paradigm_persona_affected: { tool: 'paradigm_persona', op: 'affected' },
  paradigm_persona_coverage: { tool: 'paradigm_persona', op: 'coverage' },
  paradigm_persona_create: { tool: 'paradigm_persona', op: 'create' },
  paradigm_persona_delete: { tool: 'paradigm_persona', op: 'delete' },
  paradigm_persona_get: { tool: 'paradigm_persona', op: 'get' },
  paradigm_persona_list: { tool: 'paradigm_persona', op: 'list' },
  paradigm_persona_remove_step: { tool: 'paradigm_persona', op: 'remove_step' },
  paradigm_persona_run: { tool: 'paradigm_persona', op: 'run' },
  paradigm_persona_update: { tool: 'paradigm_persona', op: 'update' },
  paradigm_persona_validate: { tool: 'paradigm_persona', op: 'validate' },
  paradigm_pipeline_abort: { tool: 'paradigm_pipeline', op: 'abort' },
  paradigm_pipeline_advance: { tool: 'paradigm_pipeline', op: 'advance' },
  paradigm_pipeline_configure: { tool: 'paradigm_pipeline', op: 'configure' },
  paradigm_pipeline_escalate: { tool: 'paradigm_pipeline', op: 'escalate' },
  paradigm_pipeline_list: { tool: 'paradigm_pipeline', op: 'list' },
  paradigm_pipeline_start: { tool: 'paradigm_pipeline', op: 'start' },
  paradigm_pipeline_status: { tool: 'paradigm_pipeline', op: 'status' },
  paradigm_platform_annotate: { tool: 'paradigm_platform', op: 'annotate' },
  paradigm_platform_clear: { tool: 'paradigm_platform', op: 'clear' },
  paradigm_platform_highlight: { tool: 'paradigm_platform', op: 'highlight' },
  paradigm_platform_navigate: { tool: 'paradigm_platform', op: 'navigate' },
  paradigm_platform_observe: { tool: 'paradigm_platform', op: 'observe' },
  paradigm_plugin_check: { tool: 'paradigm_status', args: { check: 'plugins' } },
  paradigm_pm_postflight: { tool: 'paradigm_pm', op: 'postflight' },
  paradigm_pm_preflight: { tool: 'paradigm_pm', op: 'preflight' },
  paradigm_portal_add_gate: { tool: 'paradigm_purpose', op: 'portal_add_gate' },
  paradigm_portal_add_route: { tool: 'paradigm_purpose', op: 'portal_add_route' },
  paradigm_practice_context: { tool: 'paradigm_habits', op: 'practice_context' },
  paradigm_propose_block: { tool: 'paradigm_propose_block' },
  paradigm_protocol_get: { tool: 'paradigm_protocol', op: 'get' },
  paradigm_protocol_record: { tool: 'paradigm_protocol', op: 'record' },
  paradigm_protocol_search: { tool: 'paradigm_protocol', op: 'search' },
  paradigm_protocol_update: { tool: 'paradigm_protocol', op: 'update' },
  paradigm_protocol_validate: { tool: 'paradigm_protocol', op: 'validate' },
  paradigm_purpose_add_aspect: { tool: 'paradigm_purpose', op: 'add_aspect' },
  paradigm_purpose_add_component: { tool: 'paradigm_purpose', op: 'add_component' },
  paradigm_purpose_add_flow: { tool: 'paradigm_purpose', op: 'add_flow' },
  paradigm_purpose_add_gate: { tool: 'paradigm_purpose', op: 'add_gate' },
  paradigm_purpose_add_signal: { tool: 'paradigm_purpose', op: 'add_signal' },
  paradigm_purpose_add_state: { tool: 'paradigm_purpose', op: 'add_state' },
  paradigm_purpose_init: { tool: 'paradigm_purpose', op: 'init' },
  paradigm_purpose_link: { tool: 'paradigm_purpose', op: 'link' },
  paradigm_purpose_remove: { tool: 'paradigm_purpose', op: 'remove' },
  paradigm_purpose_rename: { tool: 'paradigm_purpose', op: 'rename' },
  paradigm_purpose_validate: { tool: 'paradigm_purpose', op: 'validate' },
  paradigm_reindex: { tool: 'paradigm_reindex' },
  paradigm_related: { tool: 'paradigm_related' },
  paradigm_retrieve: { tool: 'paradigm_retrieve' },
  paradigm_ripple: { tool: 'paradigm_ripple' },
  paradigm_scenario_list: { tool: 'paradigm_classroom', op: 'scenario_list' },
  paradigm_scenario_record: { tool: 'paradigm_classroom', op: 'scenario_record' },
  paradigm_scenario_run: { tool: 'paradigm_classroom', op: 'scenario_run' },
  paradigm_search: { tool: 'paradigm_search' },
  paradigm_sentinel_add_pattern: { tool: 'paradigm_sentinel', op: 'add_pattern' },
  paradigm_sentinel_app_state: { tool: 'paradigm_sentinel', op: 'app_state' },
  paradigm_sentinel_events: { tool: 'paradigm_sentinel', op: 'events' },
  paradigm_sentinel_flow_activity: { tool: 'paradigm_sentinel', op: 'flow_activity' },
  paradigm_sentinel_logs: { tool: 'paradigm_sentinel', op: 'logs' },
  paradigm_sentinel_metrics: { tool: 'paradigm_sentinel', op: 'metrics' },
  paradigm_sentinel_patterns: { tool: 'paradigm_sentinel', op: 'patterns' },
  paradigm_sentinel_record: { tool: 'paradigm_sentinel', op: 'record' },
  paradigm_sentinel_resolve: { tool: 'paradigm_sentinel', op: 'resolve' },
  paradigm_sentinel_schemas: { tool: 'paradigm_sentinel', op: 'schemas' },
  paradigm_sentinel_scopes: { tool: 'paradigm_sentinel', op: 'scopes' },
  paradigm_sentinel_services: { tool: 'paradigm_sentinel', op: 'services' },
  paradigm_sentinel_show: { tool: 'paradigm_sentinel', op: 'show' },
  paradigm_sentinel_stats: { tool: 'paradigm_sentinel', op: 'stats' },
  paradigm_sentinel_suggest_pattern: { tool: 'paradigm_sentinel', op: 'suggest_pattern' },
  paradigm_sentinel_traces: { tool: 'paradigm_sentinel', op: 'traces' },
  paradigm_sentinel_triage: { tool: 'paradigm_sentinel', op: 'triage' },
  paradigm_sentinel_validate_symbol: { tool: 'paradigm_sentinel', op: 'validate_symbol' },
  paradigm_session_checkpoint: { tool: 'paradigm_session', op: 'checkpoint' },
  paradigm_session_health: { tool: 'paradigm_session', op: 'health' },
  paradigm_session_recover: { tool: 'paradigm_session', op: 'recover' },
  paradigm_session_stats: { tool: 'paradigm_session', op: 'stats' },
  paradigm_status: { tool: 'paradigm_status' },
  paradigm_syllabus_get: { tool: 'paradigm_classroom', op: 'syllabus_get' },
  paradigm_syllabus_list: { tool: 'paradigm_classroom', op: 'syllabus_list' },
  paradigm_syllabus_record: { tool: 'paradigm_classroom', op: 'syllabus_record' },
  paradigm_symphony_approve_file: { tool: 'paradigm_symphony', op: 'approve_file' },
  paradigm_symphony_peek: { tool: 'paradigm_symphony', op: 'peek' },
  paradigm_symphony_poll: { tool: 'paradigm_symphony', op: 'poll' },
  paradigm_symphony_request_file: { tool: 'paradigm_symphony', op: 'request_file' },
  paradigm_symphony_send: { tool: 'paradigm_symphony', op: 'send' },
  paradigm_symphony_status: { tool: 'paradigm_symphony', op: 'status' },
  paradigm_symphony_thread: { tool: 'paradigm_symphony', op: 'thread' },
  paradigm_tags: { tool: 'paradigm_tags', op: 'list' },
  paradigm_tags_suggest: { tool: 'paradigm_tags', op: 'suggest' },
  paradigm_task_create: { tool: 'paradigm_task', op: 'create' },
  paradigm_task_done: { tool: 'paradigm_task', op: 'done' },
  paradigm_task_list: { tool: 'paradigm_task', op: 'list' },
  paradigm_task_shelve: { tool: 'paradigm_task', op: 'shelve' },
  paradigm_task_update: { tool: 'paradigm_task', op: 'update' },
  paradigm_tool_activate: { tool: 'paradigm_tool_activate' },
  paradigm_university_pack_list: { tool: 'paradigm_university', op: 'pack_list' },
  paradigm_university_search: { tool: 'paradigm_university', op: 'search' },
  paradigm_wisdom_context: { tool: 'paradigm_wisdom', op: 'context' },
  paradigm_wisdom_expert: { tool: 'paradigm_wisdom', op: 'expert' },
  paradigm_wisdom_promote: { tool: 'paradigm_wisdom', op: 'promote' },
  paradigm_wisdom_record: { tool: 'paradigm_wisdom', op: 'record' },
  paradigm_work_log_record: { tool: 'paradigm_journal', op: 'work_log_record' },
  paradigm_work_log_search: { tool: 'paradigm_journal', op: 'work_log_search' },
  paradigm_workspace_reindex: { tool: 'paradigm_reindex', args: { scope: 'workspace' } },
};

/** Number of legacy names in the map. */
export const LEGACY_TOOL_COUNT = Object.keys(LEGACY_TOOL_MAP).length;

/**
 * Names 9.0 removed, a whole family or single ops of a family that stays, and
 * what to call instead (null: nothing replaces it). Not callable. The error a call returns, the doctor row and the
 * migrate rewrite read this; LEGACY_TOOL_MAP must not hold them, since every
 * key there is a registered handler.
 *   - paradigm_assessment: every op only forwarded to lore since 5.36. An
 *     assessment is a lore entry; an arc is an `arc:<id>` tag.
 *   - paradigm_graduation: a habit's tier changed nothing. The one reader, the
 *     habit evaluator's skip of a habit "graduated to a hook", loaded the store
 *     with a require() the built server cannot resolve, so it never skipped.
 *   - the paradigm_ambient ops of the 8.x learning machinery (spec F6) and
 *     paradigm_notebook op `promote`: a note is written by paradigm_notebook op
 *     `add`, which validates its trigger; a journal entry becomes a note only
 *     through paradigm_classroom op `promote`, under a person's ruling.
 *   - paradigm_agent op `expertise`: it ranked agents by a per-symbol
 *     confidence score that nothing has written since 9.0 stopped updating
 *     profiles from lore. Work is routed by medium (`judges`), not by score.
 */
export const REMOVED_TOOL_MAP: Record<string, LegacyToolTarget | null> = {
  paradigm_assessment_arc_close: { tool: 'paradigm_lore', op: 'update' },
  paradigm_assessment_arc_create: { tool: 'paradigm_lore', op: 'record' },
  paradigm_assessment_get: { tool: 'paradigm_lore', op: 'get' },
  paradigm_assessment_list: { tool: 'paradigm_lore', op: 'search' },
  paradigm_assessment_record: { tool: 'paradigm_lore', op: 'record' },
  paradigm_assessment_search: { tool: 'paradigm_lore', op: 'search' },
  paradigm_assessment: { tool: 'paradigm_lore' },
  paradigm_graduate_check: null,
  paradigm_graduate_status: null,
  paradigm_graduation: null,
  paradigm_ambient_engage: null,
  paradigm_ambient_health: null,
  paradigm_ambient_learn: null,
  paradigm_ambient_learn_postflight: null,
  paradigm_ambient_nominations: null,
  paradigm_ambient_promote: null,
  paradigm_notebook_promote: null,
  paradigm_agent_expertise: null,
};
