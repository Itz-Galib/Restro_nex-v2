import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./lib/auth";
import { LangProvider } from "./lib/i18n";
import { ApprovalProvider, DialogProvider, ToastProvider } from "./components/ui";
import "./styles.css";
import "./admin.css";
import "./kitchen.css";
import "./workspace.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <LangProvider>
        <ToastProvider>
          <DialogProvider>
          <ApprovalProvider>
            <AuthProvider>
              <App />
            </AuthProvider>
          </ApprovalProvider>
          </DialogProvider>
        </ToastProvider>
      </LangProvider>
    </BrowserRouter>
  </React.StrictMode>
);
