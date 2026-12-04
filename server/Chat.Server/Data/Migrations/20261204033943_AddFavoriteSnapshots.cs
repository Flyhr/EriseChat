using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Chat.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddFavoriteSnapshots : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_favorites_messages_message_id",
                table: "favorites");

            migrationBuilder.AddColumn<string>(
                name: "conversation_title",
                table: "favorites",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "sender_avatar_file_id",
                table: "favorites",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "sender_name",
                table: "favorites",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "snapshot_json",
                table: "favorites",
                type: "TEXT",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "conversation_title",
                table: "favorites");

            migrationBuilder.DropColumn(
                name: "sender_avatar_file_id",
                table: "favorites");

            migrationBuilder.DropColumn(
                name: "sender_name",
                table: "favorites");

            migrationBuilder.DropColumn(
                name: "snapshot_json",
                table: "favorites");

            migrationBuilder.AddForeignKey(
                name: "FK_favorites_messages_message_id",
                table: "favorites",
                column: "message_id",
                principalTable: "messages",
                principalColumn: "id",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
