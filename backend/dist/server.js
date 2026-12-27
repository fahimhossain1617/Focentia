"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const morgan_1 = __importDefault(require("morgan"));
const dotenv_1 = __importDefault(require("dotenv"));
const aiRoutes_1 = __importDefault(require("./routes/aiRoutes"));
const mindRoutes_1 = __importDefault(require("./routes/mindRoutes"));
const diaryRoutes_1 = __importDefault(require("./routes/diaryRoutes"));
const focusRoutes_1 = __importDefault(require("./routes/focusRoutes"));
const learningRoutes_1 = __importDefault(require("./routes/learningRoutes"));
const taskRoutes_1 = __importDefault(require("./routes/taskRoutes"));
const noteRoutes_1 = __importDefault(require("./routes/noteRoutes"));
const userRoutes_1 = __importDefault(require("./routes/userRoutes"));
const notificationRoutes_1 = __importDefault(require("./routes/notificationRoutes"));
const reviewRoutes_1 = __importDefault(require("./routes/reviewRoutes"));
const supervisorRoutes_1 = __importDefault(require("./routes/supervisorRoutes"));
const gloryRoutes_1 = __importDefault(require("./routes/gloryRoutes"));
const gloryTranscribeRoutes_1 = __importDefault(require("./routes/gloryTranscribeRoutes"));
const syncRoutes_1 = __importDefault(require("./routes/syncRoutes"));
const transcribeRoutes_1 = __importDefault(require("./routes/transcribeRoutes"));
const studyPagesRoutes_1 = __importStar(require("./routes/studyPagesRoutes"));
const http_1 = require("http");
const webSocketService_1 = require("./services/webSocketService");
const notificationSchedulerService_1 = require("./services/notificationSchedulerService");
// Load environment variables
dotenv_1.default.config();
(0, studyPagesRoutes_1.validateExpressOcrEnvOnStartup)();
const app = (0, express_1.default)();
const port = process.env.PORT || 5000;
// Trust first reverse proxy (e.g. Vercel, Cloudflare, Nginx)
app.set('trust proxy', 1);
const allowedOrigins = [
    process.env.FRONTEND_URL,
    'https://focentia.vercel.app',
    'https://focus-forge-fahimhossain1617-7909s-projects.vercel.app',
    'https://localhost',
    'capacitor://localhost',
    'http://localhost',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5000',
].filter(Boolean);
if (process.env.ALLOWED_ORIGINS) {
    process.env.ALLOWED_ORIGINS.split(',').forEach((o) => {
        const trimmed = o.trim();
        if (trimmed && !allowedOrigins.includes(trimmed)) {
            allowedOrigins.push(trimmed);
        }
    });
}
// Middleware
app.use((0, helmet_1.default)({ crossOriginResourcePolicy: false }));
app.use((0, cors_1.default)({
    origin: (origin, callback) => {
        // Allow non-browser requests or same-origin / internal requests
        if (!origin)
            return callback(null, true);
        if (allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
            return callback(null, true);
        }
        return callback(new Error('Blocked by CORS policy'));
    },
    credentials: true,
}));
app.use(express_1.default.json({ limit: '50mb' }));
app.use(express_1.default.urlencoded({ limit: '50mb', extended: true }));
app.use((0, morgan_1.default)('dev'));
app.get('/', (req, res) => {
    res.json({ status: 'ok', service: 'focentia-backend', timestamp: new Date().toISOString() });
});
app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'focentia-backend', timestamp: new Date().toISOString() });
});
// Routes
app.use('/api/sync', syncRoutes_1.default);
app.use('/api/crypto', syncRoutes_1.default);
app.use('/api/transcribe', transcribeRoutes_1.default);
app.use('/api/study-pages', studyPagesRoutes_1.default);
app.use('/api/ai', aiRoutes_1.default);
app.use('/api/mind', mindRoutes_1.default);
app.use('/api/diary', diaryRoutes_1.default);
app.use('/api/focus', focusRoutes_1.default);
app.use('/api/learning', learningRoutes_1.default);
app.use('/api/tasks', taskRoutes_1.default);
app.use('/api/notes', noteRoutes_1.default);
app.use('/api/user', userRoutes_1.default);
app.use('/api/notifications', notificationRoutes_1.default);
app.use('/api/reviews', reviewRoutes_1.default);
app.use('/api/supervisor', supervisorRoutes_1.default);
app.use('/api/glory', gloryRoutes_1.default);
app.use('/api/glory', gloryTranscribeRoutes_1.default);
// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
// Error handling middleware
app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400))) {
        return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal Server Error' });
});
// Start the server
const host = process.env.HOST || '0.0.0.0';
const server = (0, http_1.createServer)(app);
(0, webSocketService_1.setupWebSocketServer)(server);
// Start background notification scheduler worker
(0, notificationSchedulerService_1.startNotificationScheduler)(60000);
server.listen(Number(port), host, () => {
    console.log(`Focentia Backend running on http://${host}:${port}`);
});
