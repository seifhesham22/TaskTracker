using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using Quartz;
using TaskTracker.API.Data;
using TaskTracker.API.Data.DataLoaders;
using TaskTracker.API.Data.Seeders;
using TaskTracker.API.Domain.Entities;
using TaskTracker.API.Features.Auth.Login;
using TaskTracker.API.Features.Auth.Logout;
using TaskTracker.API.Features.Auth.Register;
using TaskTracker.API.Features.Boards.CreateBoard;
using TaskTracker.API.Features.Boards.GetBoard;
using TaskTracker.API.Features.Notifications.GetNotifications;
using TaskTracker.API.Features.Projects.AddProjectMember;
using TaskTracker.API.Features.Projects.ArchiveProject;
using TaskTracker.API.Features.Projects.CreateProject;
using TaskTracker.API.Features.Projects.GetProjects;
using TaskTracker.API.Features.Projects.GetProjectSummary;
using TaskTracker.API.Features.Projects.GetSchedule;
using TaskTracker.API.Features.Projects.GetWorkload;
using TaskTracker.API.Features.Projects.RemoveProjectMember;
using TaskTracker.API.Features.Projects.RestoreProject;
using TaskTracker.API.Features.Projects.SetWorkloadThreshold;
using TaskTracker.API.Features.Sprints.AddTasksToSprint;
using TaskTracker.API.Features.Sprints.CloseSprint;
using TaskTracker.API.Features.Sprints.CreateSprint;
using TaskTracker.API.Features.Sprints.DeleteSprint;
using TaskTracker.API.Features.Sprints.RemoveTasksFromSprint;
using TaskTracker.API.Features.Sprints.StartSprint;
using TaskTracker.API.Features.Tasks.AddTaskComment;
using TaskTracker.API.Features.Tasks.AddTaskDependency;
using TaskTracker.API.Features.Tasks.AssignTask;
using TaskTracker.API.Features.Tasks.UnassignTask;
using TaskTracker.API.Features.Tasks.CreateTask;
using TaskTracker.API.Features.Tasks.DeleteOldTaskHistory;
using TaskTracker.API.Features.Tasks.DeleteSubtask;
using TaskTracker.API.Features.Tasks.GetBacklog;
using TaskTracker.API.Features.Tasks.GetTaskComments;
using TaskTracker.API.Features.Tasks.GetTaskHistory;
using TaskTracker.API.Features.Tasks.GetTasks;
using TaskTracker.API.Features.Tasks.MoveTask;
using TaskTracker.API.Features.Tasks.RankTask;
using TaskTracker.API.Features.Tasks.UpdateTask;
using TaskTracker.API.Features.Users.Me;
using TaskTracker.API.Shared.Auth;
using TaskTracker.API.Shared.Completion;
using TaskTracker.API.Shared.Dependencies;
using TaskTracker.API.Shared.GraphQL;
using TaskTracker.API.Shared.Membership;
using TaskTracker.API.Shared.Notifications;
using TaskTracker.API.Shared.Positions;
using TaskTracker.API.Shared.Sprints;
using TaskTracker.API.Shared.Tasks;

var builder = WebApplication.CreateBuilder(args);


builder.Services.AddDbContextFactory<ApplicationDbContext>(x =>
{
    x.UseNpgsql(builder.Configuration.GetConnectionString("DefaultConnection"));
}, ServiceLifetime.Scoped);

builder.Services
    .AddIdentity<User, IdentityRole<Guid>>(x =>
    {
        x.Password.RequiredLength = 10;
        x.Password.RequireUppercase = true;
        x.User.RequireUniqueEmail = true;
    })
    .AddEntityFrameworkStores<ApplicationDbContext>();

builder.Services
    .AddOptions<JwtOptions>()
    .BindConfiguration(JwtOptions.Section)
    .ValidateDataAnnotations()
    .ValidateOnStart();

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<IAccessTokenService, JwtAccessTokenService>();
builder.Services.AddScoped<ITokenRevocationService, TokenRevocationService>();

builder.Services
    .AddAuthentication(x =>
    {
        x.DefaultScheme = JwtBearerDefaults.AuthenticationScheme;
        x.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
        x.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
    })
    .AddJwtBearer();

builder.Services
    .AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
    .Configure<IOptions<JwtOptions>>((bearer, jwt) =>
    {
        bearer.MapInboundClaims = false;
        bearer.TokenValidationParameters = new TokenValidationParameters
        {
            ValidIssuer = jwt.Value.Issuer,
            ValidAudience = jwt.Value.Audience,
            IssuerSigningKey = jwt.Value.SigningKey(),
            ValidateIssuerSigningKey = true,
            ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
            ClockSkew = TimeSpan.FromSeconds(30),
            NameClaimType = JwtRegisteredClaimNames.Sub
        };
        bearer.Events = new JwtBearerEvents
        {
            OnTokenValidated = RevokedTokenCheck.RejectRevokedTokenAsync
        };
    });

builder.Services.AddAuthorization();

builder.Services.AddScoped<ITaskPositionService, TaskPositionService>();
builder.Services.AddScoped<ITaskCompletionGuard, TaskCompletionGuard>();
builder.Services.AddScoped<IProjectMembershipService, ProjectMembershipService>();
builder.Services.AddScoped<ITaskLookupService, TaskLookupService>();
builder.Services.AddScoped<ISprintTaskLookupService, SprintTaskLookupService>();
builder.Services.AddScoped<ITaskDependencyCycleGuard, TaskDependencyCycleGuard>();
builder.Services.AddScoped<ITaskBlockerGuard, TaskBlockerGuard>();
builder.Services.AddScoped<ITaskNotifier, TaskNotifier>();
builder.Services.AddScoped<CreateTaskHandler>();
builder.Services.AddScoped<GetTasksHandler>();
builder.Services.AddScoped<GetBacklogHandler>();
builder.Services.AddScoped<GetTaskCommentsHandler>();
builder.Services.AddScoped<GetTaskHistoryHandler>();
builder.Services.AddScoped<GetProjectsHandler>();
builder.Services.AddScoped<GetWorkloadHandler>();
builder.Services.AddScoped<GetScheduleHandler>();
builder.Services.AddScoped<GetProjectSummaryHandler>();
builder.Services.AddScoped<GetProjectForecastHandler>();
builder.Services.AddScoped<CreateProjectHandler>();
builder.Services.AddScoped<AddProjectMemberHandler>();
builder.Services.AddScoped<RemoveProjectMemberHandler>();
builder.Services.AddScoped<SetWorkloadThresholdHandler>();
builder.Services.AddScoped<ArchiveProjectHandler>();
builder.Services.AddScoped<RestoreProjectHandler>();
builder.Services.AddScoped<GetBoardHandler>();
builder.Services.AddScoped<CreateBoardHandler>();
builder.Services.AddScoped<CreateSprintHandler>();
builder.Services.AddScoped<StartSprintHandler>();
builder.Services.AddScoped<CloseSprintHandler>();
builder.Services.AddScoped<DeleteSprintHandler>();
builder.Services.AddScoped<AddTasksToSprintHandler>();
builder.Services.AddScoped<RemoveTasksFromSprintHandler>();
builder.Services.AddScoped<MoveTaskHandler>();
builder.Services.AddScoped<RankTaskHandler>();
builder.Services.AddScoped<UpdateTaskHandler>();
builder.Services.AddScoped<DeleteSubtaskHandler>();
builder.Services.AddScoped<AddTaskDependencyHandler>();
builder.Services.AddScoped<AddTaskCommentHandler>();
builder.Services.AddScoped<AssignTaskHandler>();
builder.Services.AddScoped<UnassignTaskHandler>();
builder.Services.AddScoped<RegisterHandler>();
builder.Services.AddScoped<LoginHandler>();
builder.Services.AddScoped<LogoutHandler>();
builder.Services.AddScoped<GetMeHandler>();
builder.Services.AddScoped<GetNotificationsHandler>();
builder.Services.AddDataLoader<ColumnByIdDataLoader>();
builder.Services.AddDataLoader<AssigneesByTaskIdDataLoader>();
builder.Services.AddDataLoader<MembersByProjectIdDataLoader>();
builder.Services.AddDataLoader<BoardsByProjectIdDataLoader>();
builder.Services.AddDataLoader<ColumnsByBoardIdDataLoader>();
builder.Services.AddDataLoader<TasksBlockedByTaskIdDataLoader>();
builder.Services.AddDataLoader<TasksBlockingTaskIdDataLoader>();
builder.Services.AddDataLoader<SprintsByProjectIdDataLoader>();
builder.Services.AddDataLoader<SprintsByBoardIdDataLoader>();
builder.Services.AddDataLoader<SprintResultsBySprintIdDataLoader>();
builder.Services.AddDataLoader<TasksBySprintIdDataLoader>();

builder.Services.AddQuartz(x => x.ScheduleJob<DeleteOldTaskHistoryJob>(
    trigger => trigger
        .WithIdentity(DeleteOldTaskHistoryJob.Trigger)
        .WithCronSchedule(DeleteOldTaskHistoryJob.Schedule, cron => cron.InTimeZone(TimeZoneInfo.Utc)),
    job => job
        .WithIdentity(DeleteOldTaskHistoryJob.Key)
        .DisallowConcurrentExecution()));
builder.Services.AddQuartzHostedService(x => x.WaitForJobsToComplete = true);

builder.Services
    .AddGraphQLServer()
    .AddQueryType()
    .AddMutationType()
    .AddAuthorization()
    .AddFiltering()
    .ModifyCostOptions(o => o.Filtering.VariableMultiplier = 1)
    .AddType<GetTasksQuery>()
    .AddType<GetBacklogQuery>()
    .AddType<GetTaskCommentsQuery>()
    .AddType<GetTaskHistoryQuery>()
    .AddType<GetProjectsQuery>()
    .AddType<GetWorkloadQuery>()
    .AddType<GetScheduleQuery>()
    .AddType<GetProjectSummaryQuery>()
    .AddType<CreateProjectMutation>()
    .AddType<AddProjectMemberMutation>()
    .AddType<RemoveProjectMemberMutation>()
    .AddType<SetWorkloadThresholdMutation>()
    .AddType<ArchiveProjectMutation>()
    .AddType<RestoreProjectMutation>()
    .AddType<GetBoardQuery>()
    .AddType<CreateBoardMutation>()
    .AddType<CreateSprintMutation>()
    .AddType<StartSprintMutation>()
    .AddType<CloseSprintMutation>()
    .AddType<DeleteSprintMutation>()
    .AddType<AddTasksToSprintMutation>()
    .AddType<RemoveTasksFromSprintMutation>()
    .AddType<CreateTaskMutation>()
    .AddType<MoveTaskMutation>()
    .AddType<RankTaskMutation>()
    .AddType<UpdateTaskMutation>()
    .AddType<DeleteSubtaskMutation>()
    .AddType<AddTaskDependencyMutation>()
    .AddType<AddTaskCommentMutation>()
    .AddType<AssignTaskMutation>()
    .AddType<UnassignTaskMutation>()
    .AddType<RegisterMutation>()
    .AddType<LoginMutation>()
    .AddType<LogoutMutation>()
    .AddType<MeQuery>()
    .AddType<GetNotificationsQuery>()
    .AddErrorFilter<DomainErrorFilter>()
    .ModifyRequestOptions(o => o.IncludeExceptionDetails = builder.Environment.IsDevelopment());

builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
    policy.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));

builder.Services.AddControllers();

builder.Services.AddOpenApi();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    await DbSeeder.SeedAsync(app.Services);
    await DbSeeder.SeedProjectAsync(app.Services);
}

if (app.Environment.IsDevelopment())
    app.UseCors();
else
    app.UseHttpsRedirection();

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapGraphQL();

app.Run();