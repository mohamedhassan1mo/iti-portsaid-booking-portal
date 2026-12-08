import { Component } from "react";

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || "Unexpected rendering error.",
    };
  }

  componentDidCatch(error, info) {
    console.error("UI ErrorBoundary caught:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-gray-100 flex items-center justify-center p-6">
          <div className="bg-white rounded-2xl shadow-lg border border-red-100 max-w-md w-full p-6 text-center flex flex-col gap-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-red-100 text-[#961d2c] flex items-center justify-center font-bold text-xl">
              !
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-800">Something went wrong on this page</h2>
              <p className="text-xs text-gray-500 mt-1 break-words">{this.state.errorMessage}</p>
            </div>
            <div className="flex gap-3 justify-center">
              <button
                type="button"
                onClick={() => window.location.assign("/")}
                className="px-4 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50"
              >
                Go to Dashboard
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623]"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
