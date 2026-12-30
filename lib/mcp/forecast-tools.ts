/** Public MCP tool names for Stima Luce. Old names stay as hidden aliases. */
export const CREATE_ELECTRICITY_FORECAST_TOOL = "create_electricity_forecast";
export const LIST_ELECTRICITY_FORECASTS_TOOL = "list_electricity_forecasts";
export const GET_ELECTRICITY_FORECAST_TOOL = "get_electricity_forecast";
export const UPDATE_ELECTRICITY_FORECAST_TOOL = "update_electricity_forecast";
export const DELETE_ELECTRICITY_FORECAST_TOOL = "delete_electricity_forecast";
export const MANAGE_ELECTRICITY_FORECAST_NOTIFICATIONS_TOOL = "manage_electricity_forecast_notifications";

export const LEGACY_FORECAST_TOOL_ALIASES = {
  forecast_anno_luce: CREATE_ELECTRICITY_FORECAST_TOOL,
  list_anno_luce_forecasts: LIST_ELECTRICITY_FORECASTS_TOOL,
  get_anno_luce_forecast: GET_ELECTRICITY_FORECAST_TOOL,
  update_anno_luce_forecast: UPDATE_ELECTRICITY_FORECAST_TOOL,
  delete_anno_luce_forecast: DELETE_ELECTRICITY_FORECAST_TOOL,
  manage_anno_luce_notifications: MANAGE_ELECTRICITY_FORECAST_NOTIFICATIONS_TOOL,
} as const;

export const HIDDEN_FORECAST_TOOL_NAMES = new Set(Object.keys(LEGACY_FORECAST_TOOL_ALIASES));

export const ELECTRICITY_FORECAST_PROTECTED_TOOLS = new Set([
  LIST_ELECTRICITY_FORECASTS_TOOL,
  GET_ELECTRICITY_FORECAST_TOOL,
  UPDATE_ELECTRICITY_FORECAST_TOOL,
  DELETE_ELECTRICITY_FORECAST_TOOL,
  MANAGE_ELECTRICITY_FORECAST_NOTIFICATIONS_TOOL,
  "list_anno_luce_forecasts",
  "get_anno_luce_forecast",
  "update_anno_luce_forecast",
  "delete_anno_luce_forecast",
  "manage_anno_luce_notifications",
]);

export const ELECTRICITY_FORECAST_MIXED_TOOLS = new Set([
  CREATE_ELECTRICITY_FORECAST_TOOL,
  "forecast_anno_luce",
]);

export function canonicalForecastToolName(name: string) {
  return LEGACY_FORECAST_TOOL_ALIASES[name as keyof typeof LEGACY_FORECAST_TOOL_ALIASES] ?? name;
}

export function isElectricityForecastTool(name: string | null | undefined) {
  if (!name) return false;
  const canonical = canonicalForecastToolName(name);
  return (
    canonical === CREATE_ELECTRICITY_FORECAST_TOOL ||
    ELECTRICITY_FORECAST_PROTECTED_TOOLS.has(canonical) ||
    ELECTRICITY_FORECAST_PROTECTED_TOOLS.has(name)
  );
}
