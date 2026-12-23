import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, HashRouter, Route, Routes } from "react-router-dom";

// Electron loads via file:// — use HashRouter to avoid 404s on deep paths.
// Detect via protocol as well, since the preload's `rubix` global may not yet
// be visible at module-evaluation time in some Electron builds.
const isElectronEnv =
  typeof window !== "undefined" &&
  ((window as any).rubix?.isElectron === true ||
    window.location.protocol === "file:");
const Router = isElectronEnv ? HashRouter : BrowserRouter;
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Index from "./pages/Index.tsx";
import Login from "./pages/Login.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import AuthCallback from "./pages/AuthCallback.tsx";
import NotFound from "./pages/NotFound.tsx";
import RubixProfile from "./pages/RubixProfile.tsx";
import Messages from "./pages/Messages.tsx";
import Store from "./pages/Store.tsx";
import StoreGame from "./pages/StoreGame.tsx";
import Library from "./pages/Library.tsx";
import DeveloperApply from "./pages/DeveloperApply.tsx";
import DeveloperDashboard from "./pages/DeveloperDashboard.tsx";
import GameForm from "./pages/GameForm.tsx";
import AdminReview from "./pages/AdminReview.tsx";
import ClipViewer from "./pages/ClipViewer.tsx";
import ClipsFeed from "./pages/ClipsFeed.tsx";
import Passport from "./pages/Passport.tsx";
import ModManager from "./pages/KspMods.tsx";
import MinecraftManager from "./pages/MinecraftManager.tsx";
import { lazy, Suspense } from "react";

const ConsolePage = lazy(() => import("./pages/Console.tsx"));
import { MinecraftErrorBoundary } from "./components/MinecraftErrorBoundary";
import { UploadDock } from "./components/clips/UploadDock";
import { RequireRubixAuth } from "./components/RequireRubixAuth";
import { LinkSteamPrompt } from "./components/LinkSteamPrompt";
import { UpdateNotifier } from "./components/UpdateNotifier";
import { UpdateSplash } from "./components/UpdateSplash";
import { ControllerModeProvider } from "./hooks/useControllerMode";
import { IncomingCallToast } from "./components/messaging/IncomingCallToast";
import { MiniCallWidget } from "./components/messaging/MiniCallWidget";
import { PresenceManager } from "./components/PresenceManager";
import { ScreenshotHotkeyManager } from "./components/ScreenshotHotkeyManager";
import { ClipHotkeyManager } from "./components/ClipHotkeyManager";
import { KeybindManager } from "./components/KeybindManager";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ControllerModeProvider>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <UpdateNotifier />
      <UpdateSplash />
      <Router>
        <PresenceManager />
        <ScreenshotHotkeyManager />
        <ClipHotkeyManager />
        <KeybindManager />
        <IncomingCallToast />
        <MiniCallWidget />
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route
            path="/"
            element={
              <RequireRubixAuth>
                <>
                  <LinkSteamPrompt />
                  <Index />
                </>
              </RequireRubixAuth>
            }
          />
          <Route
            path="/console"
            element={
              <RequireRubixAuth>
                <Suspense fallback={<div className="fixed inset-0 bg-background" />}>
                  <ConsolePage />
                </Suspense>
              </RequireRubixAuth>
            }
          />
          <Route
            path="/messages"
            element={
              <RequireRubixAuth>
                <Messages />
              </RequireRubixAuth>
            }
          />
          <Route
            path="/u/:username"
            element={
              <RequireRubixAuth>
                <RubixProfile />
              </RequireRubixAuth>
            }
          />
          <Route path="/store" element={<Store />} />
          <Route path="/store/:slug" element={<StoreGame />} />
          <Route
            path="/library"
            element={
              <RequireRubixAuth>
                <Library />
              </RequireRubixAuth>
            }
          />
          <Route
            path="/developer/apply"
            element={
              <RequireRubixAuth>
                <DeveloperApply />
              </RequireRubixAuth>
            }
          />
          <Route
            path="/developer"
            element={
              <RequireRubixAuth>
                <DeveloperDashboard />
              </RequireRubixAuth>
            }
          />
          <Route
            path="/developer/games/:id"
            element={
              <RequireRubixAuth>
                <GameForm />
              </RequireRubixAuth>
            }
          />
          <Route
            path="/admin/review"
            element={
              <RequireRubixAuth>
                <AdminReview />
              </RequireRubixAuth>
            }
          />
          <Route path="/clips" element={<ClipsFeed />} />
          <Route path="/clip/:slug" element={<ClipViewer />} />
          <Route
            path="/mods"
            element={
              <RequireRubixAuth>
                <ModManager />
              </RequireRubixAuth>
            }
          />
          <Route
            path="/mods/minecraft"
            element={
              <RequireRubixAuth>
                <MinecraftErrorBoundary>
                  <MinecraftManager />
                </MinecraftErrorBoundary>
              </RequireRubixAuth>
            }
          />
          <Route
            path="/passport"
            element={
              <RequireRubixAuth>
                <Passport />
              </RequireRubixAuth>
            }
          />
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
        <UploadDock />
      </Router>
    </TooltipProvider>
    </ControllerModeProvider>
  </QueryClientProvider>
);

export default App;
