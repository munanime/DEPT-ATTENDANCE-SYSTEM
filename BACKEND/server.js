const express = require("express");
const cors = require("cors");
require("dotenv").config();

const authRoutes = require("./routes/auth.routes");
const registerRoutes = require("./routes/register.routes");
const studentRoutes = require("./routes/student.routes");
const courseRoutes = require("./routes/course.routes");
const lecturerRoutes = require("./routes/lecturer.routes");
const adminRoutes = require("./routes/admin.routes");
const notificationRoutes = require("./routes/notification.routes");
const semesterRoutes = require("./routes/semester.routes");

const app = express();

const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Homepage
app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "CS Attendance System Backend is running!"
    });
});

// Authentication
app.use("/api/auth", authRoutes);

// Registration
app.use("/api/register", registerRoutes);

// Student Dashboard
app.use("/api/student", studentRoutes);

// Courses
app.use("/api/courses", courseRoutes);

// Lecturer Routes
app.use("/api/lecturer", lecturerRoutes);

// Department Admin Routes
app.use("/api/admin", adminRoutes);

// In-app notifications
app.use("/api/notifications", notificationRoutes);
app.use("/api/semesters", semesterRoutes);


// Start Server
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});