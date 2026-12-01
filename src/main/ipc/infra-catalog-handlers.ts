import { INFRA_CATALOG } from "../infra-catalog-data";
import { handler, type IpcGroupHandlers } from "./define-ipc-group";

export function infraCatalogIpcHandlers(): Pick<IpcGroupHandlers, "infraCatalog"> {
  return {
    infraCatalog: {
      list: handler(() => INFRA_CATALOG),
    },
  };
}
