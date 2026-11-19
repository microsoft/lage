import cloudpackInternal from "@ms-cloudpack/eslint-plugin-internal";
import tseslint from "typescript-eslint";

export default tseslint.config(cloudpackInternal.configs.recommended);
